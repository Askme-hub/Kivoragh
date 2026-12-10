-- Controlled payment pilot: no gate is enabled by this migration.
-- The allowlist is private and empty initially. All real initiation remains disabled.
BEGIN;
DO $guard$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled AND NOT order_bridge_enabled AND NOT payment_connection_enabled) THEN RAISE EXCEPTION 'Keep instant checkout disabled while installing pilot controls'; END IF;
END;
$guard$;
ALTER TABLE public.pickup_instant_policy ADD COLUMN IF NOT EXISTS pilot_only boolean NOT NULL DEFAULT true;
CREATE TABLE IF NOT EXISTS public.pickup_instant_pilot_customers(
 customer_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 maximum_total numeric(12,2) NOT NULL DEFAULT 100 CHECK(maximum_total>0 AND maximum_total<=1000),
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.pickup_instant_pilot_customers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_instant_pilot_customers FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.pickup_instant_pilot_eligible(_customer_id uuid,_total numeric DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
 SELECT coalesce((SELECT NOT p.pilot_only OR EXISTS(
 SELECT 1 FROM public.pickup_instant_pilot_customers a WHERE a.customer_id=_customer_id AND a.expires_at>now()
 AND (_total IS NULL OR (_total>0 AND _total<=a.maximum_total))
 ) FROM public.pickup_instant_policy p WHERE p.id=true),false);
$f$;
REVOKE ALL ON FUNCTION public.pickup_instant_pilot_eligible(uuid,numeric) FROM PUBLIC,anon,authenticated,service_role;

-- Bind pilot eligibility to the same transaction as creation or payment claiming.
CREATE OR REPLACE FUNCTION public.pickup_assert_instant_pilot(_customer_id uuid,_total numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_pilot boolean; v_cap numeric;
BEGIN
 SELECT pilot_only INTO v_pilot FROM public.pickup_instant_policy WHERE id=true AND enabled AND order_bridge_enabled AND payment_connection_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Instant payment connection disabled'; END IF;
 IF _total IS NULL OR _total<=0 OR _total>1000000000 OR _total<>round(_total,2) THEN RAISE EXCEPTION 'Invalid instant payment amount'; END IF;
 IF v_pilot THEN
  SELECT maximum_total INTO v_cap FROM public.pickup_instant_pilot_customers WHERE customer_id=_customer_id AND expires_at>clock_timestamp() FOR SHARE;
  IF NOT FOUND OR _total>v_cap THEN RAISE EXCEPTION 'Instant payment pilot unavailable for this account or amount'; END IF;
 END IF;
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_assert_instant_pilot(uuid,numeric) FROM PUBLIC,anon,authenticated,service_role;

DO $patch$
DECLARE v_def text; v_new text;
BEGIN
 v_def:=pg_get_functiondef('public.pickup_instant_payment_ui(uuid)'::regprocedure);
 IF position('public.pickup_instant_pilot_eligible(v_user,NULL)' IN v_def)=0 THEN
  v_new:=replace(v_def,' IF _group_id IS NULL THEN',' v_enabled:=v_enabled AND public.pickup_instant_pilot_eligible(v_user,NULL);' || chr(10) || ' IF _group_id IS NULL THEN');
  IF v_new=v_def THEN RAISE EXCEPTION 'Unexpected payment UI definition'; END IF;
  v_def:=v_new;
  v_new:=replace(v_def,' v_master:=public.my_checkout_group_payment(v_group);',' v_enabled:=v_enabled AND public.pickup_instant_pilot_eligible(v_user,v_total);' || chr(10) || ' v_master:=public.my_checkout_group_payment(v_group);');
  IF v_new=v_def THEN RAISE EXCEPTION 'Unexpected payment amount projection'; END IF;
  EXECUTE v_new;
 END IF;
 v_def:=pg_get_functiondef('public.pickup_server_prepare_instant_group(uuid,uuid,uuid,jsonb,text,text,numeric)'::regprocedure);
 IF position('public.pickup_assert_instant_pilot(_customer_id,_expected_total)' IN v_def)=0 THEN
  v_new:=replace(v_def,' PERFORM set_config(''request.jwt.claim.sub'',_customer_id::text,true);',' PERFORM public.pickup_assert_instant_pilot(_customer_id,_expected_total);' || chr(10) || ' PERFORM set_config(''request.jwt.claim.sub'',_customer_id::text,true);');
  IF v_new=v_def THEN RAISE EXCEPTION 'Unexpected trusted bridge definition'; END IF;
  EXECUTE v_new;
 END IF;
END;
$patch$;

CREATE OR REPLACE FUNCTION public.pickup_group_payment_release(_customer_id uuid,_group_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_instant boolean; v_enabled boolean; v_pilot boolean; v_total numeric;
BEGIN
 IF _customer_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.checkout_groups WHERE id=_group_id AND customer_id=_customer_id) THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
 SELECT EXISTS(SELECT 1 FROM public.pickup_instant_group_requests WHERE group_id=_group_id) INTO v_instant;
 SELECT enabled AND order_bridge_enabled AND payment_connection_enabled,pilot_only INTO v_enabled,v_pilot FROM public.pickup_instant_policy WHERE id=true;
 IF v_instant THEN
  SELECT external_amount_due INTO v_total FROM public.checkout_group_financials WHERE group_id=_group_id AND payment_method='online';
  v_enabled:=coalesce(v_enabled,false) AND v_total IS NOT NULL AND public.pickup_instant_pilot_eligible(_customer_id,v_total);
 ELSE
  -- During the controlled pilot do not initiate unrelated grouped payments.
  -- Already-reserved non-instant groups retain their existing recovery/OTP path.
  v_enabled:=NOT (coalesce(v_enabled,false) AND coalesce(v_pilot,true)) OR EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=_group_id);
 END IF;
 RETURN jsonb_build_object('instant',v_instant,'enabled',coalesce(v_enabled,false));
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_group_payment_release(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_group_payment_release(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.pickup_guard_pilot_group_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_count integer; v_valid integer;
BEGIN
 IF NEW.request_payload->>'type' IS DISTINCT FROM 'grouped_pickup_prepaid' OR NOT EXISTS(
 SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND enabled AND order_bridge_enabled AND payment_connection_enabled AND pilot_only FOR SHARE
 ) THEN RETURN NEW; END IF;
 IF jsonb_typeof(NEW.request_payload->'quotes') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid pilot checkout'; END IF;
 v_count:=jsonb_array_length(NEW.request_payload->'quotes');
 SELECT count(*) INTO v_valid FROM jsonb_array_elements(NEW.request_payload->'quotes') x
 JOIN public.pickup_transport_quotes q ON q.id=(x.value->>'quote_id')::uuid
 WHERE q.customer_id=NEW.customer_id AND q.instant_quote_id IS NOT NULL;
 IF v_count<1 OR v_valid<>v_count THEN RAISE EXCEPTION 'Manual grouped checkout is not included in this pilot'; END IF;
 PERFORM public.pickup_assert_instant_pilot(NEW.customer_id,(NEW.request_payload->>'expected_total')::numeric);
 RETURN NEW;
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_guard_pilot_group_insert() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS aa_pickup_pilot_group_insert ON public.checkout_groups;
CREATE TRIGGER aa_pickup_pilot_group_insert BEFORE INSERT ON public.checkout_groups FOR EACH ROW EXECUTE FUNCTION public.pickup_guard_pilot_group_insert();

CREATE OR REPLACE FUNCTION public.pickup_guard_pilot_payment_attempt()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_customer uuid; v_total numeric; v_instant boolean;
BEGIN
 IF TG_TABLE_NAME='checkout_group_provider_sessions' THEN
  IF NEW.stage NOT IN ('initial_in_flight','otp_in_flight') THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
   IF NEW.stage IS NOT DISTINCT FROM OLD.stage AND NEW.attempt_token IS NOT DISTINCT FROM OLD.attempt_token THEN RETURN NEW; END IF;
  END IF;
 END IF;
 SELECT g.customer_id,f.external_amount_due,EXISTS(SELECT 1 FROM public.pickup_instant_group_requests r WHERE r.group_id=g.id)
 INTO v_customer,v_total,v_instant FROM public.checkout_groups g JOIN public.checkout_group_financials f ON f.group_id=g.id WHERE g.id=NEW.group_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment checkout unavailable'; END IF;
 IF v_instant THEN
  PERFORM public.pickup_assert_instant_pilot(v_customer,v_total);
 ELSIF TG_TABLE_NAME='checkout_group_payment_requests' AND EXISTS(
  SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND enabled AND order_bridge_enabled AND payment_connection_enabled AND pilot_only FOR SHARE
 ) THEN
  RAISE EXCEPTION 'Non-instant master payment is not included in this pilot';
 END IF;
 RETURN NEW;
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_guard_pilot_payment_attempt() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS aa_pickup_pilot_payment_reserve ON public.checkout_group_payment_requests;
CREATE TRIGGER aa_pickup_pilot_payment_reserve BEFORE INSERT ON public.checkout_group_payment_requests FOR EACH ROW EXECUTE FUNCTION public.pickup_guard_pilot_payment_attempt();
DROP TRIGGER IF EXISTS aa_pickup_pilot_payment_claim ON public.checkout_group_provider_sessions;
CREATE TRIGGER aa_pickup_pilot_payment_claim BEFORE INSERT OR UPDATE ON public.checkout_group_provider_sessions FOR EACH ROW EXECUTE FUNCTION public.pickup_guard_pilot_payment_attempt();
COMMIT;

-- Compact release status. No private account details.
SELECT NOT p.enabled AS instant_checkout_disabled,NOT p.order_bridge_enabled AS order_bridge_disabled,NOT p.payment_connection_enabled AS payment_connection_disabled,p.pilot_only,
 (SELECT count(*) FROM public.pickup_instant_pilot_customers WHERE expires_at>now()) AS active_pilot_accounts,
 NOT has_table_privilege('authenticated','public.pickup_instant_pilot_customers','INSERT') AND NOT has_table_privilege('anon','public.pickup_instant_pilot_customers','SELECT') AS private_allowlist,
 (SELECT count(*) FROM pg_trigger WHERE tgname IN ('aa_pickup_pilot_group_insert','aa_pickup_pilot_payment_reserve','aa_pickup_pilot_payment_claim') AND tgenabled IN ('O','A'))=3 AS pilot_guards_installed,
 g.grouped_checkout_enabled,g.grouped_prepaid_enabled,g.grouped_cod_enabled,
 s.partner_checkout_enabled,s.partner_payment_enabled,s.quote_requests_enabled,s.parcel_operations_enabled,s.collection_verification_enabled,s.verification_method
FROM public.pickup_instant_policy p CROSS JOIN public.checkout_group_settings g CROSS JOIN public.pickup_settings s WHERE p.id=true AND g.id=true AND s.id=true;
