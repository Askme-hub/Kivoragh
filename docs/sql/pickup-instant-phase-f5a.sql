-- F5A: service-only order bridge and instant payment release gate.
-- No new feature is enabled. No provider calls or commercial records.
BEGIN;
DO $guard$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled AND NOT order_bridge_enabled) THEN RAISE EXCEPTION 'Instant checkout must remain disabled'; END IF;
 IF to_regprocedure('public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)') IS NULL THEN RAISE EXCEPTION 'Install phase F3 first'; END IF;
END;
$guard$;
ALTER TABLE public.pickup_instant_policy ADD COLUMN IF NOT EXISTS payment_connection_enabled boolean NOT NULL DEFAULT false;

-- Only a trusted server with a verified customer identity can invoke this wrapper.
-- Bind auth.uid() for the existing authenticated bridge in this transaction only.
CREATE OR REPLACE FUNCTION public.pickup_server_prepare_instant_group(
 _customer_id uuid,_request_key uuid,_address_id uuid,_shops jsonb,_delivery_name text,_delivery_phone text,_expected_total numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_result jsonb; v_sub text:=current_setting('request.jwt.claim.sub',true);
 v_claims text:=current_setting('request.jwt.claims',true);
BEGIN
 IF _customer_id IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=_customer_id) THEN RAISE EXCEPTION 'Customer unavailable'; END IF;
 PERFORM 1 FROM public.pickup_instant_policy WHERE id=true AND enabled AND order_bridge_enabled AND payment_connection_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Instant payment connection disabled'; END IF;
 PERFORM set_config('request.jwt.claim.sub',_customer_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',_customer_id,'role','authenticated')::text,true);
 IF auth.uid() IS DISTINCT FROM _customer_id THEN RAISE EXCEPTION 'Customer identity binding failed'; END IF;
 v_result:=public.pickup_prepare_instant_group(_request_key,_address_id,_shops,_delivery_name,_delivery_phone,_expected_total);
 PERFORM set_config('request.jwt.claim.sub',coalesce(v_sub,''),true);
 PERFORM set_config('request.jwt.claims',coalesce(nullif(v_claims,''),'{}'),true);
 RETURN v_result;
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_server_prepare_instant_group(uuid,uuid,uuid,jsonb,text,text,numeric) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_server_prepare_instant_group(uuid,uuid,uuid,jsonb,text,text,numeric) TO service_role;

-- Read-only recovery by stable request key. Does not require release flags.
CREATE OR REPLACE FUNCTION public.pickup_recover_instant_group(_request_key uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_user uuid:=auth.uid(); v_group uuid; v_total numeric;
BEGIN
 IF v_user IS NULL OR _request_key IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT r.group_id,f.order_total INTO v_group,v_total
 FROM public.pickup_instant_group_requests r JOIN public.checkout_group_financials f ON f.group_id=r.group_id
 JOIN public.checkout_groups g ON g.id=r.group_id AND g.customer_id=r.customer_id
 WHERE r.customer_id=v_user AND r.request_key=_request_key;
 IF NOT FOUND THEN RETURN jsonb_build_object('found',false); END IF;
 RETURN jsonb_build_object('found',true,'group_id',v_group,'total',v_total);
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_recover_instant_group(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_recover_instant_group(uuid) TO authenticated;

-- Check group ownership and additional instant release gate before any new provider attempt.
-- Existing non-instant grouped orders retain their existing release gates.
CREATE OR REPLACE FUNCTION public.pickup_group_payment_release(_customer_id uuid,_group_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_instant boolean; v_enabled boolean;
BEGIN
 IF _customer_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.checkout_groups WHERE id=_group_id AND customer_id=_customer_id) THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
 SELECT EXISTS(SELECT 1 FROM public.pickup_instant_group_requests WHERE group_id=_group_id) INTO v_instant;
 SELECT enabled AND order_bridge_enabled AND payment_connection_enabled INTO v_enabled FROM public.pickup_instant_policy WHERE id=true;
 RETURN jsonb_build_object('instant',v_instant,'enabled',NOT v_instant OR coalesce(v_enabled,false));
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_group_payment_release(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_group_payment_release(uuid,uuid) TO service_role;

-- Owner-scoped status reconciliation reference; never an internal allocation ref.
CREATE OR REPLACE FUNCTION public.pickup_group_reconciliation_reference(_customer_id uuid,_group_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_reference text;
BEGIN
 IF _customer_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.checkout_groups WHERE id=_group_id AND customer_id=_customer_id) THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
 SELECT reference INTO v_reference FROM public.checkout_group_payment_requests
 WHERE group_id=_group_id AND customer_id=_customer_id AND provider='moolre' AND currency='GHS';
 IF v_reference IS NULL THEN RETURN jsonb_build_object('reserved',false); END IF;
 IF v_reference !~ '^KVG-PAY-[a-f0-9]{32}$' THEN RAISE EXCEPTION 'Invalid master reference'; END IF;
 RETURN jsonb_build_object('reserved',true,'reference',v_reference);
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_group_reconciliation_reference(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_group_reconciliation_reference(uuid,uuid) TO service_role;

-- The original order bridge remains private even to service_role.
REVOKE ALL ON FUNCTION public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
SELECT enabled AS instant_checkout_enabled,order_bridge_enabled,payment_connection_enabled,
 has_function_privilege('service_role','public.pickup_server_prepare_instant_group(uuid,uuid,uuid,jsonb,text,text,numeric)','EXECUTE') AS trusted_server_bridge,
 NOT has_function_privilege('authenticated','public.pickup_server_prepare_instant_group(uuid,uuid,uuid,jsonb,text,text,numeric)','EXECUTE') AND NOT has_function_privilege('anon','public.pickup_server_prepare_instant_group(uuid,uuid,uuid,jsonb,text,text,numeric)','EXECUTE') AS direct_customer_bridge_blocked,
 has_function_privilege('authenticated','public.pickup_recover_instant_group(uuid)','EXECUTE') AS scoped_recovery_installed
FROM public.pickup_instant_policy WHERE id=true;
