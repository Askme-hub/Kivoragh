-- F6A: enforce authoritative OTP expiry and unresolved checkout guard.
-- No orders, provider requests, or payment activation. Read-only compatibility audit follows.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled AND NOT order_bridge_enabled AND NOT payment_connection_enabled) THEN RAISE EXCEPTION 'Keep instant checkout disabled during this migration'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.pickup_instant_payment_ui(_group_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_user uuid:=auth.uid(); v_enabled boolean; v_group uuid; v_total numeric;
 v_master jsonb; v_session jsonb; v_reserved boolean; v_order uuid; v_stage text; v_status text; v_attempts integer;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT enabled AND order_bridge_enabled AND payment_connection_enabled INTO v_enabled FROM public.pickup_instant_policy WHERE id=true;
 v_enabled:=coalesce(v_enabled,false) AND EXISTS(SELECT 1 FROM public.checkout_group_settings WHERE id=true AND grouped_checkout_enabled AND grouped_prepaid_enabled)
 AND EXISTS(SELECT 1 FROM public.pickup_settings WHERE id=true AND partner_checkout_enabled AND partner_payment_enabled AND quote_requests_enabled AND parcel_operations_enabled AND collection_verification_enabled AND verification_method='otp');
 IF _group_id IS NULL THEN
  SELECT r.group_id INTO v_group FROM public.pickup_instant_group_requests r
  JOIN public.checkout_groups g ON g.id=r.group_id AND g.customer_id=v_user
  WHERE r.customer_id=v_user AND EXISTS(SELECT 1 FROM public.checkout_group_orders c JOIN public.orders o ON o.id=c.order_id WHERE c.group_id=r.group_id AND o.status='pending_payment' AND o.payment_status='pending')
  ORDER BY g.id LIMIT 1;
 ELSE
  SELECT r.group_id INTO v_group FROM public.pickup_instant_group_requests r JOIN public.checkout_groups g ON g.id=r.group_id AND g.customer_id=v_user WHERE r.group_id=_group_id AND r.customer_id=v_user;
 END IF;
 IF v_group IS NULL THEN RETURN jsonb_build_object('enabled',v_enabled,'found',false); END IF;
 SELECT order_total INTO v_total FROM public.checkout_group_financials WHERE group_id=v_group AND payment_method='online';
 SELECT c.order_id INTO v_order FROM public.checkout_group_orders c JOIN public.orders o ON o.id=c.order_id AND o.user_id=v_user WHERE c.group_id=v_group ORDER BY c.order_id LIMIT 1;
 IF v_total IS NULL OR v_order IS NULL THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
 v_master:=public.my_checkout_group_payment(v_group);
 v_status:=coalesce(v_master->>'payment_status','unknown');
 SELECT EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group) INTO v_reserved;
 IF v_reserved THEN
  v_session:=public.my_checkout_group_provider_session(v_group);
  v_stage:=coalesce(v_session->>'stage','unknown');
  IF coalesce(v_session->>'otp_attempts_remaining','') ~ '^[0-9]$' THEN v_attempts:=(v_session->>'otp_attempts_remaining')::integer; END IF;
 ELSE v_stage:='not_reserved'; END IF;
 RETURN jsonb_build_object('enabled',v_enabled,'found',true,'group_id',v_group,'first_order_id',v_order,'total',v_total,'payment_status',v_status,'reserved',v_reserved,'stage',v_stage,
 'start_allowed',v_enabled AND NOT v_reserved AND v_status='awaiting_payment',
 'otp_allowed',v_enabled AND v_reserved AND v_status='payment_pending' AND v_stage='otp_required' AND coalesce(v_attempts,0)>0 AND coalesce(v_session->>'otp_available','false')='true',
 'otp_attempts_remaining',coalesce(v_attempts,0));
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_instant_payment_ui(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_instant_payment_ui(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.pickup_server_prepare_instant_group(
 _customer_id uuid,_request_key uuid,_address_id uuid,_shops jsonb,_delivery_name text,_delivery_phone text,_expected_total numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_result jsonb; v_sub text:=current_setting('request.jwt.claim.sub',true);
 v_claims text:=current_setting('request.jwt.claims',true);
BEGIN
 IF _customer_id IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=_customer_id) THEN RAISE EXCEPTION 'Customer unavailable'; END IF;
 -- Serialize recovery and new instant orders for the verified customer.
 PERFORM pg_advisory_xact_lock(hashtextextended('grouped-pickup-customer:'||_customer_id::text,0));
 PERFORM 1 FROM public.pickup_instant_policy WHERE id=true AND enabled AND order_bridge_enabled AND payment_connection_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Instant payment connection disabled'; END IF;
 -- New request keys may not bypass an unresolved previous instant checkout.
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_group_requests WHERE customer_id=_customer_id AND request_key=_request_key)
 AND EXISTS(
 SELECT 1 FROM public.pickup_instant_group_requests r
 JOIN public.checkout_group_orders c ON c.group_id=r.group_id
 JOIN public.orders o ON o.id=c.order_id
 WHERE r.customer_id=_customer_id AND (
 (o.status='pending_payment' AND o.payment_status='pending')
 OR EXISTS(SELECT 1 FROM public.checkout_group_payment_reviews x WHERE x.group_id=r.group_id AND x.status='pending')
 OR (EXISTS(SELECT 1 FROM public.checkout_group_payment_requests p WHERE p.group_id=r.group_id)
 AND NOT EXISTS(SELECT 1 FROM public.checkout_group_payment_receipts p WHERE p.group_id=r.group_id)
 AND o.payment_status<>'paid')
 )) THEN RAISE EXCEPTION 'Recover the previous instant checkout first'; END IF;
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


COMMIT;
SELECT jsonb_build_object(
 'instant_checkout_enabled',p.enabled,
 'order_bridge_enabled',p.order_bridge_enabled,
 'payment_connection_enabled',p.payment_connection_enabled,
 'otp_session_expiry_guard_installed',position('v_session->>''otp_available''' IN pg_get_functiondef('public.pickup_instant_payment_ui(uuid)'::regprocedure))>0,
 'unresolved_checkout_guard_installed',position('Recover the previous instant checkout first' IN pg_get_functiondef('public.pickup_server_prepare_instant_group(uuid,uuid,uuid,jsonb,text,text,numeric)'::regprocedure))>0,
 'single_order_constraints',(
 SELECT coalesce(jsonb_agg(jsonb_build_object('table',c.conrelid::regclass::text,'name',c.conname,'definition',pg_get_constraintdef(c.oid)) ORDER BY c.conrelid::regclass::text,c.conname),'[]'::jsonb)
 FROM pg_constraint c WHERE c.contype='c' AND c.conrelid IN(
 'public.checkout_groups'::regclass,'public.checkout_group_financials'::regclass,'public.checkout_group_orders'::regclass,
 'public.checkout_group_payment_requests'::regclass,'public.checkout_group_payment_allocations'::regclass,'public.checkout_group_provider_sessions'::regclass)),
 'payment_count_guards',(
 SELECT coalesce(jsonb_agg(jsonb_build_object('function',f.proname,'definition',pg_get_functiondef(f.oid)) ORDER BY f.proname),'[]'::jsonb)
 FROM pg_proc f JOIN pg_namespace n ON n.oid=f.pronamespace WHERE n.nspname='public' AND f.prokind='f' AND (
 f.proname IN ('begin_checkout_group_provider_payment','claim_checkout_group_otp_attempt','record_verified_checkout_group_payment')
 OR (f.proname LIKE '%checkout_group%' AND (f.prosrc ~* '(expected_order_count|minimum_sellers|between 2 and|< 2|<2|>=2|>= 2)') AND f.proname NOT IN ('my_checkout_group_payment','finalize_verified_checkout_group','create_grouped_pickup_checkout'))
 ))
) AS verification_result
FROM public.pickup_instant_policy p WHERE id=true;
