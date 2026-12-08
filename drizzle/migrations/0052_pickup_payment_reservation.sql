-- Phase 5D: single-use payment reservation for a partner pickup order.
-- No external provider call, verified-payment finalization or parcel creation.
-- Keep every release gate false until the existing finalizer, OTP, cancellation,
-- and settlement integration have been audited and tested.
BEGIN;
ALTER TABLE public.pickup_settings ADD COLUMN partner_payment_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE public.pickup_payment_requests (
  order_id uuid PRIMARY KEY REFERENCES public.pickup_order_assignments(order_id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL,
  reference text NOT NULL UNIQUE CHECK(char_length(reference) BETWEEN 10 AND 80),
  amount numeric(12,2) NOT NULL CHECK(amount>0 AND amount<='1000000000'::numeric),
  channel text NOT NULL CHECK(channel IN ('MTN','TELECEL','AT')),
  payer text NOT NULL CHECK(length(payer)=10 AND left(payer,1)='0' AND translate(payer,'0123456789','')=''),
  reserved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.pickup_payment_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_payment_requests FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER pickup_payment_request_immutable BEFORE UPDATE OR DELETE ON public.pickup_payment_requests
  FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_payment_request_no_truncate BEFORE TRUNCATE ON public.pickup_payment_requests
  FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();
COMMENT ON TABLE public.pickup_payment_requests IS
  'One immutable initial collection reservation per partner order. A reservation is not evidence of submission or payment. Unknown provider outcomes require status recovery, not automatic resubmission. No client reads.';

-- Only a future trusted authenticated server handler may call this function.
-- The single successful claim grants permission to submit the initial request
-- once. An ambiguous or lost response must be reconciled against the saved
-- reference, never treated as permission to submit another collection.
CREATE FUNCTION public.pickup_claim_payment_request(_customer_id uuid,_order_id uuid,_channel text,_payer text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_a public.pickup_order_assignments%ROWTYPE; v_o public.orders%ROWTYPE;
  v_r public.pickup_payment_requests%ROWTYPE; v_q public.pickup_transport_quotes%ROWTYPE;
  v_ref text; v_payer text; v_latest uuid; v_items jsonb; v_expected jsonb;
BEGIN
  IF _customer_id IS NULL OR _order_id IS NULL THEN RAISE EXCEPTION 'Order unavailable'; END IF;
  SELECT * INTO v_a FROM public.pickup_order_assignments WHERE order_id=_order_id AND customer_id=_customer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
  -- Same station -> seller -> partnership order as checkout preparation.
  PERFORM 1 FROM public.pickup_stations WHERE id=v_a.station_id FOR UPDATE;
  PERFORM 1 FROM public.seller_profiles WHERE user_id=v_a.seller_id FOR SHARE;
  PERFORM 1 FROM public.seller_pickup_partnerships WHERE id=v_a.partnership_id FOR SHARE;
  SELECT * INTO v_o FROM public.orders WHERE id=_order_id AND user_id=_customer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
  SELECT * INTO v_r FROM public.pickup_payment_requests WHERE order_id=_order_id;
  IF FOUND THEN
    IF v_r.customer_id IS DISTINCT FROM _customer_id OR v_o.payment_reference IS DISTINCT FROM v_r.reference
      OR v_o.total IS DISTINCT FROM v_r.amount OR v_o.payment_method IS DISTINCT FROM 'online'
      OR v_o.store_credit_applied IS DISTINCT FROM 0::numeric THEN
      RAISE EXCEPTION 'Payment requires support review; do not pay again'; END IF;
    -- Existing reservations can be recovered even after a release gate closes.
    RETURN jsonb_build_object('order_id',_order_id,'reference',v_r.reference,'amount',v_r.amount,
      'should_submit',false,'payment_status',v_o.payment_status,'order_status',v_o.status);
  END IF;
  PERFORM 1 FROM public.pickup_settings WHERE id=true AND quote_requests_enabled
    AND partner_checkout_enabled AND partner_payment_enabled AND parcel_operations_enabled
    AND collection_verification_enabled AND verification_method='otp' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Partner payment is disabled'; END IF;
  IF v_o.status IS DISTINCT FROM 'pending_payment' OR v_o.payment_status IS DISTINCT FROM 'pending'
    OR v_o.payment_method IS DISTINCT FROM 'online' OR v_o.payment_reference IS NOT NULL
    OR v_o.delivery_type IS DISTINCT FROM 'pickup' OR v_o.total IS DISTINCT FROM v_a.order_total
    OR v_o.shipping_fee IS DISTINCT FROM (v_a.handling_fee+v_a.transport_fee)
    OR v_o.store_credit_applied IS DISTINCT FROM 0::numeric OR v_o.discount IS DISTINCT FROM 0::numeric
    OR v_o.coupon_code IS NOT NULL OR COALESCE(v_o.refund_status,'none')<>'none' THEN
    RAISE EXCEPTION 'Order requires support review; do not pay again'; END IF;
  IF _channel IS NULL OR _channel NOT IN ('MTN','TELECEL','AT') THEN RAISE EXCEPTION 'Invalid mobile money network'; END IF;
  v_payer:=translate(trim(COALESCE(_payer,'')),'+ -()','');
  IF length(v_payer)=12 AND left(v_payer,3)='233' THEN v_payer:='0'||substr(v_payer,4);
  ELSIF length(v_payer)=9 THEN v_payer:='0'||v_payer; END IF;
  IF length(v_payer)<>10 OR left(v_payer,1)<>'0' OR translate(v_payer,'0123456789','')<>'' THEN
    RAISE EXCEPTION 'Invalid Ghana mobile money number'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_stations WHERE id=v_a.station_id AND status='approved' AND 'parcel_collection'=ANY(collection_services))
    OR NOT public.is_approved_seller(v_a.seller_id)
    OR NOT EXISTS(SELECT 1 FROM public.seller_pickup_partnerships WHERE id=v_a.partnership_id
      AND seller_id=v_a.seller_id AND station_id=v_a.station_id AND status='active') THEN
    RAISE EXCEPTION 'Pickup partnership unavailable'; END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_station_members WHERE station_id=v_a.station_id AND user_id=_customer_id AND status='active')
    OR EXISTS(SELECT 1 FROM public.food_seller_settings WHERE seller_id=v_a.seller_id AND is_food_seller) THEN
    RAISE EXCEPTION 'Order no longer eligible for partner pickup'; END IF;
  SELECT * INTO v_q FROM public.pickup_transport_quotes WHERE id=v_a.quote_id FOR SHARE;
  IF NOT FOUND OR v_q.status IS DISTINCT FROM 'quoted' OR v_q.quote_expires_at IS NULL
    OR v_q.quote_expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Quotation expired; contact support about the pending order'; END IF;
  SELECT o.id INTO v_latest FROM public.pickup_partnership_offers o
    JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id AND d.decision='accepted'
    WHERE o.partnership_id=v_a.partnership_id ORDER BY o.version_number DESC LIMIT 1;
  IF v_latest IS DISTINCT FROM v_a.accepted_offer_id THEN RAISE EXCEPTION 'Handling agreement changed; contact support about the pending order'; END IF;
  PERFORM 1 FROM public.order_items WHERE order_id=_order_id ORDER BY id FOR SHARE;
  IF EXISTS(SELECT 1 FROM public.order_items WHERE order_id=_order_id AND
     (seller_id IS DISTINCT FROM v_a.seller_id OR fulfillment_status IN ('cancelled','shipped','delivered'))) THEN
    RAISE EXCEPTION 'Order items require support review'; END IF;
  SELECT jsonb_agg(jsonb_build_object('product_id',product_id::text,'qty',qty,'price',price) ORDER BY product_id::text)
    INTO v_items FROM public.order_items WHERE order_id=_order_id;
  SELECT jsonb_agg(jsonb_build_object('product_id',value->>'product_id','qty',(value->>'qty')::integer,'price',(value->>'price')::numeric)
    ORDER BY value->>'product_id') INTO v_expected FROM jsonb_array_elements(v_a.priced_items);
  IF v_items IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'Order items require support review'; END IF;
  -- Use the same reference shape as the existing online-payment implementation.
  v_ref:='KV-'||left(replace(_order_id::text,'-',''),12)||'-'||floor(extract(epoch FROM clock_timestamp())*1000)::bigint::text;
  IF EXISTS(SELECT 1 FROM public.orders WHERE payment_reference=v_ref) THEN RAISE EXCEPTION 'Payment reference collision; contact support'; END IF;
  INSERT INTO public.pickup_payment_requests(order_id,customer_id,reference,amount,channel,payer)
    VALUES(_order_id,_customer_id,v_ref,v_a.order_total,_channel,v_payer);
  UPDATE public.orders SET payment_reference=v_ref WHERE id=_order_id AND payment_reference IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Could not reserve payment reference'; END IF;
  RETURN jsonb_build_object('order_id',_order_id,'reference',v_ref,'amount',v_a.order_total,
    'should_submit',true,'channel',_channel,'payer',v_payer,'payment_status','pending','order_status','pending_payment');
END $$;

-- Account-only recovery metadata. Never returns payer, channel or reference.
-- Does not claim that a reserved payment was sent or received.
CREATE FUNCTION public.pickup_payment_recovery(_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_a public.pickup_order_assignments%ROWTYPE; v_o public.orders%ROWTYPE; v_r public.pickup_payment_requests%ROWTYPE; v_reserved boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO v_a FROM public.pickup_order_assignments WHERE order_id=_order_id AND customer_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
  SELECT * INTO v_o FROM public.orders WHERE id=_order_id AND user_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
  SELECT * INTO v_r FROM public.pickup_payment_requests WHERE order_id=_order_id;
  v_reserved:=FOUND;
  RETURN jsonb_build_object('order_id',_order_id,'amount',v_a.order_total,
    'payment_status',v_o.payment_status,'order_status',v_o.status,'request_reserved',v_reserved,
    'requires_review',CASE WHEN v_reserved THEN
       v_o.payment_reference IS DISTINCT FROM v_r.reference OR v_o.total IS DISTINCT FROM v_r.amount
       OR v_o.status='cancelled' OR v_o.payment_status='failed'
     ELSE v_o.payment_reference IS NOT NULL OR v_o.payment_status='paid' END);
END $$;

REVOKE EXECUTE ON FUNCTION public.pickup_claim_payment_request(uuid,uuid,text,text),
  public.pickup_payment_recovery(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_claim_payment_request(uuid,uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.pickup_payment_recovery(uuid) TO authenticated;
COMMIT;
