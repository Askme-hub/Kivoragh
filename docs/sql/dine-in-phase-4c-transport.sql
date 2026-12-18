-- Phase 4C: restaurant-only collection transport. No collection or configuration enabled.
BEGIN;
CREATE TABLE IF NOT EXISTS public.dine_in_momo_transport(
 reference text PRIMARY KEY REFERENCES public.dine_in_momo_intents(reference),
 payer_digest text NOT NULL CHECK(payer_digest ~ '^[a-f0-9]{64}$'),
 channel text NOT NULL CHECK(channel IN ('MTN','TELECEL','AT')),
 stage text NOT NULL CHECK(stage IN ('initial_claimed','otp_ready','otp_claimed','continuation_claimed','prompt','review')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 last_poll_at timestamptz
);
CREATE INDEX IF NOT EXISTS dine_in_momo_transport_rate ON public.dine_in_momo_transport(payer_digest,created_at DESC);
ALTER TABLE public.dine_in_momo_transport ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dine_in_momo_transport FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.dine_in_momo_start_transport(_token uuid,_slug text,_secret uuid,_fee numeric,_total numeric,_digest text,_channel text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE i jsonb; DECLARE ref text; DECLARE t public.dine_in_momo_transport%ROWTYPE; DECLARE seller uuid;
BEGIN
 IF _digest IS NULL OR _digest !~ '^[a-f0-9]{64}$' OR _channel IS NULL OR _channel NOT IN ('MTN','TELECEL','AT') THEN RAISE EXCEPTION 'Invalid payer'; END IF;
 -- Serialize the low-volume pilot's collection rate window. An exception rolls back preparation.
 PERFORM pg_advisory_xact_lock(4122026,44);
 i:=public.dine_in_momo_prepare(_token,_slug,_secret,_fee,_total);
 ref:=i->>'reference'; seller:=(i->>'seller_id')::uuid;
 SELECT * INTO t FROM public.dine_in_momo_transport WHERE reference=ref;
 IF FOUND THEN
  IF t.payer_digest IS DISTINCT FROM _digest OR t.channel IS DISTINCT FROM _channel THEN RAISE EXCEPTION 'Previous payer already selected'; END IF;
  RETURN jsonb_build_object('send',false,'reference',ref,'stage',t.stage,'amount',i->'collection_amount','state',i->'state');
 END IF;
 IF (SELECT count(*) FROM public.dine_in_momo_transport WHERE created_at>now()-interval '10 minutes')>=100
 OR (SELECT count(*) FROM public.dine_in_momo_transport WHERE payer_digest=_digest AND created_at>now()-interval '10 minutes')>=3
 OR (SELECT count(*) FROM public.dine_in_momo_transport t0 JOIN public.dine_in_momo_intents i0 ON i0.reference=t0.reference WHERE i0.seller_id=seller AND t0.created_at>now()-interval '10 minutes')>=20
 THEN RAISE EXCEPTION 'Please wait before requesting another payment'; END IF;
 IF NOT public.dine_in_momo_claim(ref) THEN RAISE EXCEPTION 'Payment already claimed or disabled'; END IF;
 INSERT INTO public.dine_in_momo_transport(reference,payer_digest,channel,stage) VALUES(ref,_digest,_channel,'initial_claimed');
 RETURN jsonb_build_object('send',true,'reference',ref,'stage','initial_claimed','amount',i->'collection_amount','state','claimed');
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_momo_claim_otp(_token uuid,_slug text,_secret uuid,_digest text,_channel text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record; DECLARE i public.dine_in_momo_intents%ROWTYPE; DECLARE t public.dine_in_momo_transport%ROWTYPE;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RAISE EXCEPTION 'Check in again'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=v.seller_id FOR UPDATE;
 PERFORM 1 FROM public.dine_in_tables WHERE id=v.table_id FOR UPDATE;
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RAISE EXCEPTION 'Check in again'; END IF;
 PERFORM 1 FROM public.dine_in_live_bills WHERE visit_id=v.visit_id AND seller_id=v.seller_id AND state='requested' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Open bill unavailable'; END IF;
 SELECT * INTO i FROM public.dine_in_momo_intents WHERE visit_id=v.visit_id AND seller_id=v.seller_id FOR UPDATE;
 IF NOT FOUND OR i.state<>'claimed' THEN RAISE EXCEPTION 'Payment not awaiting verification'; END IF;
 SELECT * INTO t FROM public.dine_in_momo_transport WHERE reference=i.reference FOR UPDATE;
 IF NOT FOUND OR t.stage<>'otp_ready' OR t.payer_digest IS DISTINCT FROM _digest OR t.channel IS DISTINCT FROM _channel OR t.created_at<now()-interval '10 minutes' THEN RAISE EXCEPTION 'Verification unavailable; check payment status'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=v.seller_id AND momo_enabled AND ordering_enabled) OR NOT public.dine_in_live_enabled(v.seller_id) OR NOT public.restaurant_assignment_feature(v.seller_id,'momo') THEN RAISE EXCEPTION 'Restaurant Mobile Money disabled'; END IF;
 UPDATE public.dine_in_momo_transport SET stage='otp_claimed',updated_at=clock_timestamp() WHERE reference=i.reference;
 RETURN jsonb_build_object('reference',i.reference,'amount',i.collection_amount);
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_momo_transport_transition(_ref text,_from text,_to text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE i public.dine_in_momo_intents%ROWTYPE; DECLARE t public.dine_in_momo_transport%ROWTYPE;
BEGIN
 SELECT * INTO i FROM public.dine_in_momo_intents WHERE reference=_ref;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM public.dine_in_live_bills WHERE visit_id=i.visit_id AND state='requested' FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO i FROM public.dine_in_momo_intents WHERE reference=_ref FOR UPDATE;
 SELECT * INTO t FROM public.dine_in_momo_transport WHERE reference=_ref FOR UPDATE;
 IF NOT FOUND OR t.stage IS DISTINCT FROM _from OR i.state<>'claimed' THEN RETURN false; END IF;
 IF NOT COALESCE((_from='initial_claimed' AND _to IN ('otp_ready','prompt','review')) OR
   (_from='otp_claimed' AND _to IN ('continuation_claimed','prompt','review')) OR
   (_from='continuation_claimed' AND _to IN ('prompt','review')),false) THEN RETURN false; END IF;
 IF _to='continuation_claimed' AND (NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=i.seller_id AND momo_enabled AND ordering_enabled) OR NOT public.dine_in_live_enabled(i.seller_id) OR NOT public.restaurant_assignment_feature(i.seller_id,'momo')) THEN RETURN false; END IF;
 UPDATE public.dine_in_momo_transport SET stage=_to,updated_at=clock_timestamp() WHERE reference=_ref;
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_momo_transport_status(_token uuid,_slug text,_secret uuid,_poll boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record; DECLARE i public.dine_in_momo_intents%ROWTYPE; DECLARE t public.dine_in_momo_transport%ROWTYPE; DECLARE allowed boolean:=false;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO i FROM public.dine_in_momo_intents WHERE visit_id=v.visit_id AND seller_id=v.seller_id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO t FROM public.dine_in_momo_transport WHERE reference=i.reference FOR UPDATE;
 IF _poll AND i.state='claimed' AND t.stage IN ('initial_claimed','otp_claimed','continuation_claimed','prompt','review') AND (t.last_poll_at IS NULL OR t.last_poll_at<now()-interval '15 seconds') THEN
  UPDATE public.dine_in_momo_transport SET last_poll_at=clock_timestamp() WHERE reference=i.reference; allowed:=true;
 END IF;
 RETURN jsonb_build_object('reference',i.reference,'state',i.state,'stage',t.stage,'menu_total',i.bill_amount,'provider_fee',i.customer_fee,'total_to_pay',i.collection_amount,'poll_allowed',allowed);
END $$;
REVOKE ALL ON FUNCTION public.dine_in_momo_start_transport(uuid,text,uuid,numeric,numeric,text,text),public.dine_in_momo_claim_otp(uuid,text,uuid,text,text),public.dine_in_momo_transport_transition(text,text,text),public.dine_in_momo_transport_status(uuid,text,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_momo_start_transport(uuid,text,uuid,numeric,numeric,text,text),public.dine_in_momo_claim_otp(uuid,text,uuid,text,text),public.dine_in_momo_transport_transition(text,text,text),public.dine_in_momo_transport_status(uuid,text,uuid,boolean),public.dine_in_momo_quote(uuid,text,uuid) TO service_role;
COMMIT;
SELECT (SELECT relrowsecurity FROM pg_class WHERE oid='public.dine_in_momo_transport'::regclass) AS rls_enabled,
 NOT has_table_privilege('authenticated','public.dine_in_momo_transport','SELECT') AND NOT has_table_privilege('service_role','public.dine_in_momo_transport','UPDATE') AS transport_private,
 NOT has_function_privilege('anon','public.dine_in_momo_start_transport(uuid,text,uuid,numeric,numeric,text,text)','EXECUTE') AND NOT has_function_privilege('authenticated','public.dine_in_momo_claim_otp(uuid,text,uuid,text,text)','EXECUTE') AS customer_direct_calls_blocked,
 has_function_privilege('service_role','public.dine_in_momo_start_transport(uuid,text,uuid,numeric,numeric,text,text)','EXECUTE') AS service_transport_available,
 NOT has_function_privilege('service_role','public.dine_in_momo_claim(text)','EXECUTE') AS direct_claim_private,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled OR momo_enabled) AS live_disabled,
 NOT EXISTS(SELECT 1 FROM public.dine_in_momo_transport) AS no_transport_attempts;
