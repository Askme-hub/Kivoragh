-- 0056: verified handover completes assigned prepaid order and frees space.
-- No live switch changes. Seller escrow is credited via existing trigger,
-- but escrow release, station fees and transport settlement remain separate.
BEGIN;
CREATE OR REPLACE FUNCTION public.pickup_guard_assigned_order()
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
  IF OLD.status='delivered' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Collected pickup orders require dispute review';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT IN ('pending_payment','placed','cancelled') AND NOT (
    NEW.status='delivered' AND OLD.status='placed' AND NEW.payment_status='paid'
    AND EXISTS(SELECT 1 FROM public.pickup_parcels p JOIN public.pickup_collection_proofs c ON c.parcel_id=p.id
      WHERE p.order_id=OLD.id AND p.seller_id=v_a.seller_id AND p.station_id=v_a.station_id AND c.customer_id=v_a.customer_id)
    AND EXISTS(SELECT 1 FROM public.order_items i WHERE i.order_id=OLD.id)
    AND NOT EXISTS(SELECT 1 FROM public.order_items i WHERE i.order_id=OLD.id AND i.fulfillment_status IS DISTINCT FROM 'delivered')
  ) THEN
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

CREATE OR REPLACE FUNCTION public.pickup_guard_assigned_item()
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
  IF OLD.fulfillment_status='delivered' AND NEW.fulfillment_status IS DISTINCT FROM OLD.fulfillment_status THEN
    RAISE EXCEPTION 'Collected pickup items require dispute review';
  END IF;
  IF NEW.fulfillment_status IS DISTINCT FROM OLD.fulfillment_status THEN
    IF NEW.fulfillment_status='shipped' THEN RAISE EXCEPTION 'Use the pickup parcel workflow for this order'; END IF;
    IF NEW.fulfillment_status='delivered' THEN
      IF OLD.fulfillment_status NOT IN ('pending','processing') OR OLD.fulfillment_status IS NULL OR OLD.seller_net IS NOT NULL
        OR NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments a JOIN public.pickup_parcels p ON p.order_id=a.order_id AND p.seller_id=a.seller_id AND p.station_id=a.station_id
          JOIN public.pickup_collection_proofs c ON c.parcel_id=p.id AND c.customer_id=a.customer_id
          JOIN public.orders o ON o.id=a.order_id
          WHERE a.order_id=v_order_id AND a.seller_id=OLD.seller_id AND o.payment_status='paid' AND o.status='placed'
            AND o.payment_method='online' AND o.refund_status='none' AND p.status='received') THEN
        RAISE EXCEPTION 'Use the pickup parcel workflow for this order'; END IF;
      -- Existing escrow_on_delivery trigger calculates seller earnings after this guard.
      RETURN NEW;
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

CREATE OR REPLACE FUNCTION public.pickup_dispatch_parcel(_parcel_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_p public.pickup_parcels%ROWTYPE; v_capacity integer; v_count bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_settings WHERE id=true AND parcel_operations_enabled) THEN
    RAISE EXCEPTION 'Parcel operations are disabled';
  END IF;
  SELECT * INTO v_p FROM public.pickup_parcels WHERE id=_parcel_id AND seller_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Parcel unavailable'; END IF;
  SELECT max_parcel_capacity INTO v_capacity FROM public.pickup_stations WHERE id=v_p.station_id AND status='approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station unavailable'; END IF;
  PERFORM 1 FROM public.seller_profiles WHERE user_id=auth.uid() AND status='approved' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Seller unavailable'; END IF;
  SELECT * INTO v_p FROM public.pickup_parcels WHERE id=_parcel_id AND seller_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Parcel unavailable'; END IF;
  IF v_p.status IN ('dispatched','received') THEN RETURN v_p.status; END IF;
  PERFORM 1 FROM public.seller_pickup_partnerships WHERE id=v_p.partnership_id AND station_id=v_p.station_id AND seller_id=v_p.seller_id AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active partnership required'; END IF;
  -- The order is only read and locked. No payment, fulfillment or escrow mutations.
  PERFORM 1 FROM public.orders WHERE id=v_p.order_id AND payment_status='paid'
    AND status NOT IN ('cancelled','delivered','completed')
    AND COALESCE(refund_status,'none') IN ('none','rejected') FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Eligible prepaid order required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.order_items i WHERE i.order_id=v_p.order_id AND i.seller_id=v_p.seller_id
    AND i.fulfillment_status NOT IN ('cancelled','delivered','shipped')) THEN RAISE EXCEPTION 'Eligible seller order item required'; END IF;
  -- Dispatched parcels reserve space. No concurrent seller can overbook this station.
  SELECT count(*) INTO v_count FROM public.pickup_parcels p WHERE p.station_id=v_p.station_id AND p.status IN ('dispatched','received')
    AND NOT EXISTS(SELECT 1 FROM public.pickup_collection_proofs c WHERE c.parcel_id=p.id);
  IF v_count>=v_capacity THEN RAISE EXCEPTION 'Station parcel capacity reached'; END IF;
  UPDATE public.pickup_parcels SET status='dispatched',dispatched_at=clock_timestamp(),dispatched_by=auth.uid() WHERE id=v_p.id;
  INSERT INTO public.pickup_parcel_events(parcel_id,event_type,actor_id) VALUES(v_p.id,'dispatched',auth.uid());
  RETURN 'dispatched';
END $$;


CREATE OR REPLACE FUNCTION public.pickup_confirm_collection(_station_id uuid,_barcode text,_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_p public.pickup_parcels%ROWTYPE; v_o public.orders%ROWTYPE; v_ch public.pickup_collection_challenges%ROWTYPE; v_now timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=_station_id AND status='approved' FOR UPDATE;
  IF NOT FOUND OR NOT public.is_pickup_operator(_station_id) THEN RAISE EXCEPTION 'Station operator required'; END IF;
  PERFORM public.pickup_collection_check_policy();
  SELECT * INTO v_p FROM public.pickup_parcels WHERE station_id=_station_id AND barcode=_barcode FOR UPDATE;
  IF NOT FOUND OR v_p.status<>'received' THEN RAISE EXCEPTION 'Received parcel unavailable'; END IF;
  SELECT * INTO v_o FROM public.orders WHERE id=v_p.order_id FOR UPDATE;
  IF auth.uid()=v_o.user_id OR auth.uid()=v_p.seller_id OR v_o.user_id=v_p.seller_id
     OR EXISTS(SELECT 1 FROM public.pickup_station_members m WHERE m.station_id=_station_id AND m.user_id=v_o.user_id AND m.status='active') THEN
    RAISE EXCEPTION 'Independent customer and operator required';
  END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_collection_proofs WHERE parcel_id=v_p.id) THEN
    RETURN jsonb_build_object('ok',false,'reason','already_collected');
  END IF;
  IF v_o.payment_status<>'paid' OR v_o.payment_method='cod' OR v_o.status IN ('cancelled','delivered','completed')
    OR v_o.refund_status NOT IN ('none','rejected') THEN RAISE EXCEPTION 'Eligible prepaid received parcel required'; END IF;
  SELECT * INTO v_ch FROM public.pickup_collection_challenges
    WHERE parcel_id=v_p.id AND customer_id=v_o.user_id AND revoked_at IS NULL AND consumed_at IS NULL FOR UPDATE;
  v_now:=clock_timestamp();
  IF NOT FOUND OR v_ch.expires_at<=v_now OR v_ch.attempts>=5 THEN
    RETURN jsonb_build_object('ok',false,'reason','code_unavailable');
  END IF;
  IF _code IS NULL OR _code !~ '^[0-9]{8}$' OR v_ch.code_hash IS DISTINCT FROM sha256(convert_to(v_ch.salt::text||':'||_code,'UTF8')) THEN
    UPDATE public.pickup_collection_challenges SET attempts=attempts+1 WHERE id=v_ch.id;
    RETURN jsonb_build_object('ok',false,'reason','invalid_code','attempts_remaining',4-v_ch.attempts);
  END IF;
  UPDATE public.pickup_collection_challenges SET consumed_at=v_now WHERE id=v_ch.id;
  INSERT INTO public.pickup_collection_proofs(parcel_id,challenge_id,customer_id,collected_by,collected_at)
    VALUES(v_p.id,v_ch.id,v_o.user_id,auth.uid(),v_now);
  RETURN jsonb_build_object('ok',true,'status','collected','collected_at',v_now);
END $$;


-- Runs in the same transaction as successful code consumption and proof.
-- A failure rolls back handover, escrow and order completion together.
CREATE FUNCTION public.pickup_complete_collected_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_p public.pickup_parcels%ROWTYPE; v_a public.pickup_order_assignments%ROWTYPE;
  v_o public.orders%ROWTYPE; v_count bigint; v_updated bigint; v_actual jsonb; v_expected jsonb;
BEGIN
  SELECT * INTO v_p FROM public.pickup_parcels WHERE id=NEW.parcel_id;
  SELECT * INTO v_a FROM public.pickup_order_assignments WHERE order_id=v_p.order_id;
  -- Historical custody-only fixtures have no checkout assignment. Never
  -- mutate an ordinary order on the basis of a legacy parcel record.
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT * INTO v_o FROM public.orders WHERE id=v_a.order_id FOR UPDATE;
  IF NOT FOUND OR v_o.user_id IS DISTINCT FROM v_a.customer_id OR NEW.customer_id IS DISTINCT FROM v_a.customer_id
    OR v_p.seller_id IS DISTINCT FROM v_a.seller_id OR v_p.station_id IS DISTINCT FROM v_a.station_id
    OR v_p.partnership_id IS DISTINCT FROM v_a.partnership_id OR v_p.accepted_offer_id IS DISTINCT FROM v_a.accepted_offer_id
    OR v_p.parcel_size IS DISTINCT FROM v_a.parcel_size OR v_p.handling_fee IS DISTINCT FROM v_a.handling_fee
    OR v_p.status IS DISTINCT FROM 'received' OR v_o.status IS DISTINCT FROM 'placed'
    OR v_o.payment_status IS DISTINCT FROM 'paid' OR v_o.payment_method IS DISTINCT FROM 'online'
    OR v_o.amount_paid IS DISTINCT FROM v_a.order_total OR v_o.total IS DISTINCT FROM v_a.order_total
    OR v_o.store_credit_applied IS DISTINCT FROM 0::numeric OR v_o.refund_status IS DISTINCT FROM 'none'
    OR NOT EXISTS(SELECT 1 FROM public.pickup_payment_requests r WHERE r.order_id=v_a.order_id AND r.reference=v_o.payment_reference AND r.amount=v_a.order_total AND r.customer_id=v_a.customer_id)
    OR NOT EXISTS(SELECT 1 FROM public.pickup_collection_challenges c WHERE c.id=NEW.challenge_id AND c.parcel_id=v_p.id AND c.customer_id=NEW.customer_id
      AND c.consumed_at=NEW.collected_at AND c.revoked_at IS NULL AND c.attempts<5)
  THEN RAISE EXCEPTION 'Pickup completion requires verified assigned prepaid handover'; END IF;
  PERFORM 1 FROM public.order_items WHERE order_id=v_o.id ORDER BY id FOR UPDATE;
  SELECT count(*),jsonb_agg(jsonb_build_object('product_id',product_id::text,'qty',qty,'price',price) ORDER BY product_id::text)
    INTO v_count,v_actual FROM public.order_items WHERE order_id=v_o.id;
  SELECT jsonb_agg(jsonb_build_object('product_id',value->>'product_id','qty',(value->>'qty')::integer,'price',(value->>'price')::numeric) ORDER BY value->>'product_id')
    INTO v_expected FROM jsonb_array_elements(v_a.priced_items);
  IF v_count=0 OR v_actual IS DISTINCT FROM v_expected OR EXISTS(
    SELECT 1 FROM public.order_items i WHERE i.order_id=v_o.id AND (i.seller_id IS DISTINCT FROM v_a.seller_id
      OR i.fulfillment_status IS NULL OR i.fulfillment_status NOT IN ('pending','processing') OR i.seller_net IS NOT NULL)
  ) THEN RAISE EXCEPTION 'Pickup items require reconciliation before handover'; END IF;
  -- Existing BEFORE escrow and AFTER order status/history/referral/notification
  -- triggers run normally. No direct wallet mutation or escrow release.
  UPDATE public.order_items SET fulfillment_status='delivered' WHERE order_id=v_o.id;
  GET DIAGNOSTICS v_updated=ROW_COUNT;
  IF v_updated<>v_count OR EXISTS(SELECT 1 FROM public.order_items WHERE order_id=v_o.id
    AND (fulfillment_status IS DISTINCT FROM 'delivered' OR seller_net IS NULL OR escrow_released IS DISTINCT FROM false OR escrow_release_at IS NULL))
    OR NOT EXISTS(SELECT 1 FROM public.orders WHERE id=v_o.id AND status='delivered' AND payment_status='paid')
  THEN RAISE EXCEPTION 'Pickup completion or escrow posting failed'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pickup_complete_collected_order AFTER INSERT ON public.pickup_collection_proofs
  FOR EACH ROW EXECUTE FUNCTION public.pickup_complete_collected_order();
REVOKE EXECUTE ON FUNCTION public.pickup_complete_collected_order(),public.pickup_guard_assigned_item(),
  public.pickup_guard_assigned_order(),public.pickup_dispatch_parcel(uuid),public.pickup_confirm_collection(uuid,text,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_dispatch_parcel(uuid),public.pickup_confirm_collection(uuid,text,text) TO authenticated;
COMMENT ON TABLE public.pickup_collection_proofs IS
  'Immutable verified handover. Assigned prepaid orders complete atomically and post existing seller escrow; collected parcels no longer occupy capacity. Release and station settlement require further integration.';
COMMIT;
