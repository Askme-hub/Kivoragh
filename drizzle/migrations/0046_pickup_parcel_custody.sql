-- Phase 4A: parcel custody foundation, disabled until checkout and collection are ready.
-- Run as one transaction. No changes to current order status, escrow or payments.
BEGIN;
ALTER TABLE public.pickup_settings ADD COLUMN parcel_operations_enabled boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.pickup_settings.parcel_operations_enabled IS
  'Release gate. No client RPC may enable this flag. Keep false until checkout assignment, collection and exception handling are implemented and tested.';

CREATE TABLE public.pickup_parcels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  seller_id uuid NOT NULL,
  station_id uuid NOT NULL REFERENCES public.pickup_stations(id) ON DELETE RESTRICT,
  partnership_id uuid NOT NULL REFERENCES public.seller_pickup_partnerships(id) ON DELETE RESTRICT,
  accepted_offer_id uuid NOT NULL REFERENCES public.pickup_partnership_offer_decisions(offer_id) ON DELETE RESTRICT,
  parcel_size text NOT NULL CHECK (parcel_size IN ('small','medium','large')),
  handling_fee numeric(10,2) NOT NULL CHECK (handling_fee BETWEEN 0 AND 1000),
  barcode text NOT NULL UNIQUE DEFAULT ('KVP-'||replace(gen_random_uuid()::text,'-',''))
    CHECK (barcode ~ '^KVP-[a-f0-9]{32}$'),
  status text NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared','dispatched','received')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  dispatched_at timestamptz,
  dispatched_by uuid,
  received_at timestamptz,
  received_by uuid,
  UNIQUE(order_id,seller_id),
  CHECK (
    (status='prepared' AND dispatched_at IS NULL AND dispatched_by IS NULL AND received_at IS NULL AND received_by IS NULL)
    OR (status='dispatched' AND dispatched_at IS NOT NULL AND dispatched_by IS NOT NULL AND received_at IS NULL AND received_by IS NULL)
    OR (status='received' AND dispatched_at IS NOT NULL AND dispatched_by IS NOT NULL AND received_at IS NOT NULL AND received_by IS NOT NULL AND received_at>=dispatched_at)
  )
);
COMMENT ON TABLE public.pickup_parcels IS
  'One parcel per seller per order in initial design. No client or service role inserts. Future trusted checkout must establish customer-selected station and immutable accepted fee; barcode alone never authorizes customer collection.';
CREATE INDEX pickup_parcels_station_status_idx ON public.pickup_parcels(station_id,status);
CREATE INDEX pickup_parcels_seller_idx ON public.pickup_parcels(seller_id,created_at DESC);
CREATE TABLE public.pickup_parcel_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parcel_id uuid NOT NULL REFERENCES public.pickup_parcels(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('dispatched','received')),
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(parcel_id,event_type)
);
ALTER TABLE public.pickup_parcels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_parcel_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_parcels,public.pickup_parcel_events FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.pickup_parcels,public.pickup_parcel_events TO authenticated,service_role;
CREATE POLICY "parcel commercial read" ON public.pickup_parcels FOR SELECT TO authenticated USING (
  seller_id=auth.uid() OR public.has_role(auth.uid(),'admin')
  OR public.is_pickup_operator(station_id,ARRAY['owner','manager'])
);
CREATE POLICY "parcel event commercial read" ON public.pickup_parcel_events FOR SELECT TO authenticated USING (
  EXISTS(SELECT 1 FROM public.pickup_parcels p WHERE p.id=parcel_id)
);
CREATE TRIGGER pickup_parcel_event_immutable BEFORE UPDATE OR DELETE ON public.pickup_parcel_events
  FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_parcel_event_no_truncate BEFORE TRUNCATE ON public.pickup_parcel_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();

-- Validate a trusted assignment at creation and prevent reassignment by update.
CREATE FUNCTION public.pickup_guard_parcel()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v_fee numeric;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF ROW(NEW.id,NEW.order_id,NEW.seller_id,NEW.station_id,NEW.partnership_id,NEW.accepted_offer_id,NEW.parcel_size,NEW.handling_fee,NEW.barcode,NEW.created_at)
       IS DISTINCT FROM ROW(OLD.id,OLD.order_id,OLD.seller_id,OLD.station_id,OLD.partnership_id,OLD.accepted_offer_id,OLD.parcel_size,OLD.handling_fee,OLD.barcode,OLD.created_at) THEN
      RAISE EXCEPTION 'Parcel assignment is immutable';
    END IF;
    IF NOT ((OLD.status='prepared' AND NEW.status='dispatched')
      OR (OLD.status='dispatched' AND NEW.status='received' AND NEW.dispatched_at=OLD.dispatched_at AND NEW.dispatched_by=OLD.dispatched_by)) THEN
      RAISE EXCEPTION 'Invalid parcel transition';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status<>'prepared' THEN RAISE EXCEPTION 'New parcel must be prepared'; END IF;
  -- Serialize with station approval, seller approval and pricing operations.
  PERFORM 1 FROM public.pickup_stations WHERE id=NEW.station_id AND status='approved'
    AND 'parcel_collection'=ANY(collection_services) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station unavailable'; END IF;
  PERFORM 1 FROM public.seller_profiles WHERE user_id=NEW.seller_id AND status='approved' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Seller unavailable'; END IF;
  PERFORM 1 FROM public.seller_pickup_partnerships WHERE id=NEW.partnership_id
    AND station_id=NEW.station_id AND seller_id=NEW.seller_id AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active partnership required'; END IF;
  SELECT CASE NEW.parcel_size WHEN 'small' THEN o.small_parcel_fee WHEN 'medium' THEN o.medium_parcel_fee WHEN 'large' THEN o.large_parcel_fee END
    INTO v_fee FROM public.pickup_partnership_offers o
    JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id AND d.decision='accepted'
    WHERE o.partnership_id=NEW.partnership_id
    ORDER BY o.version_number DESC LIMIT 1;
  IF v_fee IS NULL OR v_fee IS DISTINCT FROM NEW.handling_fee OR NEW.accepted_offer_id IS DISTINCT FROM (
    SELECT o.id FROM public.pickup_partnership_offers o JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id AND d.decision='accepted'
    WHERE o.partnership_id=NEW.partnership_id ORDER BY o.version_number DESC LIMIT 1
  ) THEN RAISE EXCEPTION 'Latest accepted fee required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.order_items i WHERE i.order_id=NEW.order_id AND i.seller_id=NEW.seller_id
    AND i.fulfillment_status NOT IN ('cancelled','delivered','shipped')) THEN
    RAISE EXCEPTION 'Eligible seller order item required';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pickup_guard_parcel BEFORE INSERT OR UPDATE ON public.pickup_parcels
  FOR EACH ROW EXECUTE FUNCTION public.pickup_guard_parcel();
CREATE TRIGGER pickup_parcel_no_delete BEFORE DELETE ON public.pickup_parcels
  FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_parcel_no_truncate BEFORE TRUNCATE ON public.pickup_parcels
  FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();

CREATE FUNCTION public.pickup_dispatch_parcel(_parcel_id uuid)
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
  SELECT count(*) INTO v_count FROM public.pickup_parcels WHERE station_id=v_p.station_id AND status IN ('dispatched','received');
  IF v_count>=v_capacity THEN RAISE EXCEPTION 'Station parcel capacity reached'; END IF;
  UPDATE public.pickup_parcels SET status='dispatched',dispatched_at=clock_timestamp(),dispatched_by=auth.uid() WHERE id=v_p.id;
  INSERT INTO public.pickup_parcel_events(parcel_id,event_type,actor_id) VALUES(v_p.id,'dispatched',auth.uid());
  RETURN 'dispatched';
END $$;

CREATE FUNCTION public.pickup_receive_parcel(_station_id uuid,_barcode text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_p public.pickup_parcels%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_settings WHERE id=true AND parcel_operations_enabled) THEN
    RAISE EXCEPTION 'Parcel operations are disabled';
  END IF;
  IF _barcode IS NULL OR _barcode !~ '^KVP-[a-f0-9]{32}$' THEN RAISE EXCEPTION 'Parcel unavailable'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=_station_id AND status='approved' FOR UPDATE;
  IF NOT FOUND OR NOT public.is_pickup_operator(_station_id) THEN RAISE EXCEPTION 'Station operator required'; END IF;
  SELECT * INTO v_p FROM public.pickup_parcels WHERE station_id=_station_id AND barcode=_barcode FOR UPDATE;
  IF NOT FOUND OR v_p.status='prepared' THEN RAISE EXCEPTION 'Dispatched parcel unavailable'; END IF;
  -- Receipt records custody even if the seller/partnership was later suspended.
  -- The station must still be approved; suspended-station exceptions are a future workflow.
  IF v_p.status='dispatched' THEN
    UPDATE public.pickup_parcels SET status='received',received_at=clock_timestamp(),received_by=auth.uid()
      WHERE id=v_p.id RETURNING * INTO v_p;
    INSERT INTO public.pickup_parcel_events(parcel_id,event_type,actor_id) VALUES(v_p.id,'received',auth.uid());
  END IF;
  -- Collection agents receive only these operational fields, never fees or customer details.
  RETURN jsonb_build_object('parcel_id',v_p.id,'barcode',v_p.barcode,'status',v_p.status,'received_at',v_p.received_at);
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_guard_parcel(),public.pickup_dispatch_parcel(uuid),public.pickup_receive_parcel(uuid,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_dispatch_parcel(uuid),public.pickup_receive_parcel(uuid,text) TO authenticated;
COMMIT;
