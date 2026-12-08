-- Phase 5E: verified payment -> exactly one assigned parcel.
-- Based on the deployed finalize_verified_order_payment and order/escrow
-- trigger definitions supplied on 2026-12-08. Normal order behavior retained.
-- Payment submission, OTP continuation, completed delivery and settlement
-- are NOT released by this migration. Keep all switches false.
BEGIN;

-- Lock partner order commercial fields and prevent ordinary fulfillment.
-- SECURITY DEFINER is required to read the private assignment for every actor,
-- including service-role/admin paths. Existing integrity trigger still runs.
CREATE FUNCTION public.pickup_guard_assigned_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_a public.pickup_order_assignments%ROWTYPE;
BEGIN
  SELECT * INTO v_a FROM public.pickup_order_assignments WHERE order_id=OLD.id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF ROW(NEW.id,NEW.user_id,NEW.total,NEW.item_count,NEW.shipping_fee,NEW.discount,NEW.coupon_code,
    NEW.store_credit_applied,NEW.payment_method,NEW.delivery_type,NEW.pickup_station,
    NEW.delivery_name,NEW.delivery_phone,NEW.delivery_region,NEW.delivery_city,NEW.delivery_address,
    NEW.destination_latitude,NEW.destination_longitude)
    IS DISTINCT FROM ROW(OLD.id,OLD.user_id,OLD.total,OLD.item_count,OLD.shipping_fee,OLD.discount,OLD.coupon_code,
    OLD.store_credit_applied,OLD.payment_method,OLD.delivery_type,OLD.pickup_station,
    OLD.delivery_name,OLD.delivery_phone,OLD.delivery_region,OLD.delivery_city,OLD.delivery_address,
    OLD.destination_latitude,OLD.destination_longitude) THEN
    RAISE EXCEPTION 'Partner order assignment and amounts are locked';
  END IF;
  IF NEW.payment_reference IS DISTINCT FROM OLD.payment_reference AND NOT EXISTS(
    SELECT 1 FROM public.pickup_payment_requests r WHERE r.order_id=OLD.id AND r.reference=NEW.payment_reference
      AND r.amount=v_a.order_total AND r.customer_id=v_a.customer_id
  ) THEN RAISE EXCEPTION 'Partner payment reservation required'; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT IN ('pending_payment','placed','cancelled') THEN
    RAISE EXCEPTION 'Use the pickup parcel workflow for this order';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status='placed' AND NEW.payment_status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'Partner order payment must be verified first';
  END IF;
  IF NEW.amount_paid IS DISTINCT FROM OLD.amount_paid AND NOT (NEW.payment_status='paid' AND OLD.payment_status IS DISTINCT FROM 'paid'
    AND NEW.amount_paid=v_a.order_total) THEN RAISE EXCEPTION 'Partner paid amount is locked'; END IF;
  IF NEW.refund_status IS DISTINCT FROM OLD.refund_status AND NEW.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION 'Partner refunds require cancellation or dispute review';
  END IF;
  -- Dispatch locks the order FOR SHARE before committing physical custody.
  IF NEW.status='cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' AND EXISTS(
    SELECT 1 FROM public.pickup_parcels p WHERE p.order_id=OLD.id AND p.status IN ('dispatched','received')
  ) THEN RAISE EXCEPTION 'Dispatched pickup parcels require return or dispute review'; END IF;
  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status AND NEW.payment_status='paid' THEN
    IF NEW.amount_paid IS DISTINCT FROM v_a.order_total OR NOT EXISTS(
      SELECT 1 FROM public.pickup_payment_requests r WHERE r.order_id=OLD.id AND r.reference=NEW.payment_reference
      AND r.amount=v_a.order_total AND r.customer_id=v_a.customer_id
    ) THEN RAISE EXCEPTION 'Partner verified payment reservation mismatch'; END IF;
    IF NEW.status<>'cancelled' AND NOT EXISTS(
      SELECT 1 FROM public.pickup_parcels p WHERE p.order_id=OLD.id AND p.seller_id=v_a.seller_id AND p.station_id=v_a.station_id
        AND p.partnership_id=v_a.partnership_id AND p.accepted_offer_id=v_a.accepted_offer_id
        AND p.parcel_size=v_a.parcel_size AND p.handling_fee=v_a.handling_fee
    ) THEN RAISE EXCEPTION 'Assigned parcel required before paid fulfillment'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ab_pickup_guard_assigned_order BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.pickup_guard_assigned_order();

-- Enforce before escrow_on_delivery, even for trusted service/admin paths.
-- Collection proof alone is not permission to release earnings in this stage.
-- The future settlement migration must explicitly integrate delivered state.
CREATE FUNCTION public.pickup_guard_assigned_item()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order_id uuid; v_status text;
BEGIN
  IF TG_OP='INSERT' THEN v_order_id:=NEW.order_id; ELSE v_order_id:=OLD.order_id; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE order_id=v_order_id)
    AND (TG_OP<>'UPDATE' OR NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE order_id=NEW.order_id)) THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP<>'UPDATE' THEN RAISE EXCEPTION 'Assigned pickup order items are locked'; END IF;
  IF (to_jsonb(NEW)-ARRAY['fulfillment_status','rider_name','rider_phone','tracking_note']::text[])
    IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['fulfillment_status','rider_name','rider_phone','tracking_note']::text[]) THEN
    RAISE EXCEPTION 'Assigned pickup order item financial fields are locked';
  END IF;
  IF NEW.fulfillment_status IS DISTINCT FROM OLD.fulfillment_status THEN
    IF NEW.fulfillment_status IN ('shipped','delivered') THEN
      RAISE EXCEPTION 'Use the pickup parcel workflow for this order';
    END IF;
    IF NEW.fulfillment_status='cancelled' THEN
      SELECT status INTO v_status FROM public.orders WHERE id=v_order_id;
      IF v_status IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Cancel the pickup order through its order workflow'; END IF;
    ELSIF NEW.fulfillment_status NOT IN ('pending','processing') OR OLD.fulfillment_status='cancelled' THEN
      RAISE EXCEPTION 'Invalid pickup fulfillment transition';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ab_pickup_guard_assigned_item BEFORE INSERT OR UPDATE OR DELETE ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.pickup_guard_assigned_item();

-- Replace the deployed finalizer in place, preserving its signature and
-- ordinary-order code path. Partner payment must match the reserved request.
-- Lock station before order, matching parcel and reservation RPC lock order.
CREATE OR REPLACE FUNCTION public.finalize_verified_order_payment(_order_id uuid,_reference text,_external_amount numeric)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order public.orders%ROWTYPE; v_expected numeric; v_credit numeric;
  v_credit_spent numeric; v_credit_refunded boolean;
  v_a public.pickup_order_assignments%ROWTYPE; v_r public.pickup_payment_requests%ROWTYPE;
  v_partner boolean; v_parcel uuid; v_actual jsonb; v_priced jsonb; v_error text;
BEGIN
  IF _external_amount IS NULL OR _external_amount='NaN'::numeric OR _external_amount<0
    OR _external_amount>1000000000 OR _external_amount<>round(_external_amount,2) THEN
    RAISE EXCEPTION 'Invalid verified payment amount'; END IF;
  SELECT * INTO v_a FROM public.pickup_order_assignments WHERE order_id=_order_id;
  v_partner:=FOUND;
  IF v_partner THEN
    PERFORM 1 FROM public.pickup_stations WHERE id=v_a.station_id FOR UPDATE;
    PERFORM 1 FROM public.seller_profiles WHERE user_id=v_a.seller_id FOR SHARE;
    PERFORM 1 FROM public.seller_pickup_partnerships WHERE id=v_a.partnership_id FOR SHARE;
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id=_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_order.payment_reference IS DISTINCT FROM _reference THEN RAISE EXCEPTION 'Payment reference mismatch'; END IF;
  v_credit:=coalesce(v_order.store_credit_applied,0);
  v_expected:=round(v_order.total-v_credit,2);
  IF v_expected IS NULL OR v_expected<0 OR _external_amount<>v_expected THEN RAISE EXCEPTION 'Payment amount mismatch'; END IF;
  IF _external_amount>0 AND (nullif(trim(_reference),'') IS NULL OR v_order.payment_method IS DISTINCT FROM 'online') THEN
    RAISE EXCEPTION 'Invalid online payment'; END IF;
  IF _external_amount=0 AND (v_order.payment_method IS DISTINCT FROM 'store_credit' OR v_credit<=0 OR _reference IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid Store Credit payment'; END IF;
  IF v_partner THEN
    SELECT * INTO v_r FROM public.pickup_payment_requests WHERE order_id=_order_id;
    IF NOT FOUND OR v_r.reference IS DISTINCT FROM _reference OR v_r.amount IS DISTINCT FROM _external_amount
      OR v_r.customer_id IS DISTINCT FROM v_order.user_id OR v_a.customer_id IS DISTINCT FROM v_order.user_id
      OR v_a.order_total IS DISTINCT FROM _external_amount OR v_credit<>0 OR _external_amount<=0 THEN
      RAISE EXCEPTION 'Partner payment reservation mismatch'; END IF;
  END IF;
  IF v_order.payment_status='paid' THEN
    IF v_order.status='cancelled' THEN RETURN 'review'; END IF;
    IF v_partner AND NOT EXISTS(SELECT 1 FROM public.pickup_parcels WHERE order_id=_order_id AND seller_id=v_a.seller_id) THEN
      RETURN 'review';
    END IF;
    RETURN 'already_paid';
  END IF;
  SELECT coalesce(sum(amount),0) INTO v_credit_spent FROM public.marketing_wallet_transactions
    WHERE order_id=v_order.id AND user_id=v_order.user_id AND transaction_type='store_credit_spend'
      AND status='completed' AND idempotency_key='store-credit-spend:'||v_order.id::text;
  SELECT EXISTS(SELECT 1 FROM public.marketing_wallet_transactions WHERE order_id=v_order.id AND user_id=v_order.user_id
    AND transaction_type='store_credit_refund' AND status='completed') INTO v_credit_refunded;
  -- Original late-payment handling: never reopen cancelled/failed orders.
  IF v_order.status='cancelled' OR v_order.payment_status IN ('failed','cancelled') OR v_credit_refunded OR v_credit_spent<>v_credit THEN
    IF _external_amount=0 THEN RETURN 'blocked'; END IF;
    IF v_order.status NOT IN ('cancelled','pending_payment','placed','pending_confirmation') THEN
      RAISE EXCEPTION 'Payment requires administrator reconciliation'; END IF;
    UPDATE public.orders SET status='cancelled',payment_status='paid',amount_paid=v_order.total,
      refund_status=CASE WHEN refund_status='refunded' THEN 'refunded' ELSE 'pending' END,
      cancelled_at=coalesce(cancelled_at,now()),
      refund_note='Late verified payment requires review. External amount: GHS '||_external_amount::text
      WHERE id=_order_id;
    RETURN 'review';
  END IF;
  IF v_order.payment_status IS DISTINCT FROM 'pending' OR v_order.status NOT IN ('pending_payment','placed') THEN
    RAISE EXCEPTION 'Order is not eligible for payment confirmation'; END IF;
  IF v_partner THEN
    -- Verify exact immutable item snapshot again; price/quantity cannot change.
    PERFORM 1 FROM public.order_items WHERE order_id=_order_id ORDER BY id FOR SHARE;
    SELECT jsonb_agg(jsonb_build_object('product_id',product_id::text,'qty',qty,'price',price) ORDER BY product_id::text)
      INTO v_actual FROM public.order_items WHERE order_id=_order_id;
    SELECT jsonb_agg(jsonb_build_object('product_id',value->>'product_id','qty',(value->>'qty')::integer,'price',(value->>'price')::numeric) ORDER BY value->>'product_id')
      INTO v_priced FROM jsonb_array_elements(v_a.priced_items);
    -- A known business rejection is routed to refund review. Unexpected
    -- database errors are not swallowed; reconciliation can retry safely.
    BEGIN
      IF v_actual IS DISTINCT FROM v_priced OR EXISTS(SELECT 1 FROM public.order_items WHERE order_id=_order_id
        AND (seller_id IS DISTINCT FROM v_a.seller_id OR fulfillment_status IS NULL OR fulfillment_status NOT IN ('pending','processing'))) THEN
        RAISE EXCEPTION 'Assigned items unavailable';
      END IF;
      IF NOT EXISTS(SELECT 1 FROM public.pickup_settings WHERE id=true AND parcel_operations_enabled AND collection_verification_enabled
          AND verification_method='otp') THEN RAISE EXCEPTION 'Pickup collection unavailable'; END IF;
      IF EXISTS(SELECT 1 FROM public.pickup_station_members WHERE station_id=v_a.station_id AND user_id=v_a.customer_id AND status='active') THEN
        RAISE EXCEPTION 'Independent customer account required'; END IF;
      INSERT INTO public.pickup_parcels(order_id,seller_id,station_id,partnership_id,accepted_offer_id,parcel_size,handling_fee)
        VALUES(_order_id,v_a.seller_id,v_a.station_id,v_a.partnership_id,v_a.accepted_offer_id,v_a.parcel_size,v_a.handling_fee)
        RETURNING id INTO v_parcel;
    EXCEPTION WHEN raise_exception THEN
      GET STACKED DIAGNOSTICS v_error=MESSAGE_TEXT;
      IF v_error NOT IN ('Station unavailable','Seller unavailable','Active partnership required','Latest accepted fee required',
        'Eligible seller order item required','Assigned items unavailable','Pickup collection unavailable','Independent customer account required') THEN
        RAISE;
      END IF;
      -- Verified funds are recorded, never presented as unpaid just because
      -- physical fulfillment became unavailable. Existing stock/refund
      -- triggers handle cancellation exactly as for other online orders.
      UPDATE public.orders SET status='cancelled',payment_status='paid',amount_paid=v_order.total,refund_status='pending',
        cancelled_at=coalesce(cancelled_at,now()),refund_note='Verified partner payment requires refund review: '||v_error
        WHERE id=_order_id;
      RETURN 'review';
    END;
  END IF;
  -- Parcel insertion and this paid transition commit atomically.
  UPDATE public.orders SET payment_status='paid',amount_paid=v_order.total,status='placed' WHERE id=_order_id;
  RETURN 'finalized';
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_guard_assigned_order(),public.pickup_guard_assigned_item(),
  public.finalize_verified_order_payment(uuid,text,numeric) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.finalize_verified_order_payment(uuid,text,numeric) TO service_role;
COMMIT;
