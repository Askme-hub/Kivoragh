-- 0054: guarded initial Moolre submission and OTP continuation.
-- No provider call is made in SQL. All gates remain false.
BEGIN;
CREATE TABLE public.pickup_payment_provider_state (
  order_id uuid PRIMARY KEY REFERENCES public.pickup_payment_requests(order_id) ON DELETE RESTRICT,
  stage text NOT NULL CHECK(stage IN ('initial_in_flight','otp_required','otp_in_flight','prompt','review')),
  attempt_token uuid NOT NULL DEFAULT gen_random_uuid(),
  otp_attempts integer NOT NULL DEFAULT 0 CHECK(otp_attempts BETWEEN 0 AND 3),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.pickup_payment_provider_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_payment_provider_state FROM PUBLIC,anon,authenticated,service_role;

-- One transactional preparation and initial claim. Only the first successful
-- invocation may submit. Existing reservations without state are review-only.
CREATE FUNCTION public.pickup_begin_provider_payment(_customer_id uuid,_quote_id uuid,_expected_total numeric,
  _expected_items jsonb,_delivery_name text,_delivery_phone text,_channel text,_payer text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order jsonb; v_claim jsonb; v_id uuid; v_token uuid; v_state text;
BEGIN
  v_order:=public.pickup_prepare_quoted_order(_customer_id,_quote_id,_expected_total,_expected_items,_delivery_name,_delivery_phone);
  v_id:=(v_order->>'order_id')::uuid;
  v_claim:=public.pickup_claim_payment_request(_customer_id,v_id,_channel,_payer);
  IF (v_claim->>'should_submit')::boolean IS DISTINCT FROM true THEN
    SELECT stage INTO v_state FROM public.pickup_payment_provider_state WHERE order_id=v_id;
    RETURN jsonb_build_object('order_id',v_id,'amount',v_claim->'amount','should_submit',false,
      'stage',CASE WHEN v_claim->>'payment_status'='paid' AND v_claim->>'order_status'<>'cancelled' THEN 'paid'
        WHEN v_claim->>'payment_status'<>'pending' OR v_claim->>'order_status'='cancelled' THEN 'review'
        WHEN v_state='otp_required' THEN 'otp_required' ELSE 'review' END);
  END IF;
  INSERT INTO public.pickup_payment_provider_state(order_id,stage) VALUES(v_id,'initial_in_flight')
    RETURNING attempt_token INTO v_token;
  RETURN v_claim||jsonb_build_object('attempt_token',v_token,'stage','initial_in_flight');
END $$;

-- Only a recorded provider OTP challenge permits continuation. Each explicit
-- OTP attempt must claim its own token, and only one may be in flight.
CREATE FUNCTION public.pickup_claim_provider_otp(_customer_id uuid,_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_o public.orders%ROWTYPE; v_r public.pickup_payment_requests%ROWTYPE;
  v_s public.pickup_payment_provider_state%ROWTYPE; v_token uuid;
BEGIN
  SELECT * INTO v_r FROM public.pickup_payment_requests WHERE order_id=_order_id AND customer_id=_customer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
  SELECT * INTO v_o FROM public.orders WHERE id=_order_id AND user_id=_customer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
  IF v_o.payment_status='paid' AND v_o.status<>'cancelled' THEN RETURN jsonb_build_object('should_submit',false,'stage','paid'); END IF;
  IF v_o.payment_status IS DISTINCT FROM 'pending' OR v_o.status IS DISTINCT FROM 'pending_payment'
    OR v_o.payment_reference IS DISTINCT FROM v_r.reference OR v_o.total IS DISTINCT FROM v_r.amount
    OR v_o.store_credit_applied IS DISTINCT FROM 0::numeric OR v_o.payment_method IS DISTINCT FROM 'online' THEN
    RETURN jsonb_build_object('should_submit',false,'stage','review'); END IF;
  PERFORM 1 FROM public.pickup_settings WHERE id=true AND quote_requests_enabled AND partner_checkout_enabled
    AND partner_payment_enabled AND parcel_operations_enabled AND collection_verification_enabled AND verification_method='otp' FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('should_submit',false,'stage','review'); END IF;
  SELECT * INTO v_s FROM public.pickup_payment_provider_state WHERE order_id=_order_id FOR UPDATE;
  IF NOT FOUND OR v_s.stage<>'otp_required' OR v_s.otp_attempts>=3 THEN
    RETURN jsonb_build_object('should_submit',false,'stage','review'); END IF;
  v_token:=gen_random_uuid();
  UPDATE public.pickup_payment_provider_state SET stage='otp_in_flight',attempt_token=v_token,
    otp_attempts=otp_attempts+1,updated_at=clock_timestamp() WHERE order_id=_order_id;
  RETURN jsonb_build_object('should_submit',true,'order_id',_order_id,'reference',v_r.reference,
    'amount',v_r.amount,'channel',v_r.channel,'payer',v_r.payer,'attempt_token',v_token);
END $$;

-- A trusted server records only a definitive challenge, approval prompt, or
-- ambiguous/rejected outcome. No result is accepted twice or for a stale token.
-- Failed/unknown responses are review, not permission to charge again.
CREATE FUNCTION public.pickup_record_provider_result(_order_id uuid,_attempt_token uuid,_result text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_s public.pickup_payment_provider_state%ROWTYPE; v_next text;
BEGIN
  IF _result IS NULL OR _result NOT IN ('otp_required','prompt','review') THEN RAISE EXCEPTION 'Invalid provider result'; END IF;
  SELECT * INTO v_s FROM public.pickup_payment_provider_state WHERE order_id=_order_id FOR UPDATE;
  IF NOT FOUND OR v_s.attempt_token IS DISTINCT FROM _attempt_token OR v_s.stage NOT IN ('initial_in_flight','otp_in_flight') THEN
    RAISE EXCEPTION 'Provider attempt is no longer current'; END IF;
  v_next:=CASE WHEN _result='otp_required' AND v_s.otp_attempts>=3 THEN 'review' ELSE _result END;
  UPDATE public.pickup_payment_provider_state SET stage=v_next,updated_at=clock_timestamp() WHERE order_id=_order_id;
  RETURN v_next;
END $$;

-- The legacy OTP server endpoint must not be usable for partner orders.
CREATE FUNCTION public.pickup_is_partner_order(_order_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE order_id=_order_id);
$$;

-- Account-only stage metadata; no provider reference, payer or attempt token.
CREATE FUNCTION public.pickup_provider_recovery(_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_recovery jsonb; v_stage text; v_attempts integer; v_enabled boolean;
BEGIN
  v_recovery:=public.pickup_payment_recovery(_order_id);
  SELECT stage,otp_attempts INTO v_stage,v_attempts FROM public.pickup_payment_provider_state WHERE order_id=_order_id;
  SELECT quote_requests_enabled AND partner_checkout_enabled AND partner_payment_enabled AND parcel_operations_enabled
    AND collection_verification_enabled AND verification_method='otp' INTO v_enabled FROM public.pickup_settings WHERE id=true;
  RETURN v_recovery||jsonb_build_object('otp_available',COALESCE(v_enabled,false) AND COALESCE(v_stage='otp_required',false)
    AND v_recovery->>'payment_status'='pending' AND v_recovery->>'order_status'='pending_payment',
    'otp_attempts_remaining',greatest(0,3-COALESCE(v_attempts,0)));
END $$;

REVOKE EXECUTE ON FUNCTION public.pickup_begin_provider_payment(uuid,uuid,numeric,jsonb,text,text,text,text),
  public.pickup_claim_provider_otp(uuid,uuid),public.pickup_record_provider_result(uuid,uuid,text),
  public.pickup_is_partner_order(uuid),public.pickup_provider_recovery(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_begin_provider_payment(uuid,uuid,numeric,jsonb,text,text,text,text),
  public.pickup_claim_provider_otp(uuid,uuid),public.pickup_record_provider_result(uuid,uuid,text),
  public.pickup_is_partner_order(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pickup_provider_recovery(uuid) TO authenticated;
COMMIT;
