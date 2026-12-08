-- Phase 5A: partner pickup transport quote preparation.
-- Existing door delivery, seller-local pickup, checkout totals and Moolre are untouched.
-- No order, payment, inventory reservation or parcel is created by a quote.
BEGIN;
ALTER TABLE public.pickup_settings ADD COLUMN quote_requests_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE public.pickup_transport_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  seller_id uuid NOT NULL,
  station_id uuid NOT NULL REFERENCES public.pickup_stations(id) ON DELETE RESTRICT,
  partnership_id uuid NOT NULL REFERENCES public.seller_pickup_partnerships(id) ON DELETE RESTRICT,
  accepted_offer_id uuid NOT NULL REFERENCES public.pickup_partnership_offer_decisions(offer_id) ON DELETE RESTRICT,
  items jsonb NOT NULL CHECK(jsonb_typeof(items)='array' AND jsonb_array_length(items) BETWEEN 1 AND 30),
  status text NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','quoted','declined','cancelled')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  request_expires_at timestamptz NOT NULL,
  parcel_size text CHECK(parcel_size IN ('small','medium','large')),
  handling_fee numeric(10,2) CHECK(handling_fee BETWEEN 0 AND 1000),
  transport_fee numeric(10,2) CHECK(transport_fee BETWEEN 0 AND 10000),
  carrier_name text CHECK(char_length(carrier_name) BETWEEN 2 AND 100),
  carrier_reference text CHECK(char_length(carrier_reference) BETWEEN 1 AND 100),
  quoted_at timestamptz,
  quote_expires_at timestamptz,
  CHECK(customer_id<>seller_id),
  CHECK(request_expires_at>created_at),
  CHECK(
    (status IN ('requested','declined') AND parcel_size IS NULL AND handling_fee IS NULL AND transport_fee IS NULL
      AND carrier_name IS NULL AND carrier_reference IS NULL AND quoted_at IS NULL AND quote_expires_at IS NULL)
    OR (status IN ('quoted','cancelled') AND parcel_size IS NOT NULL AND handling_fee IS NOT NULL AND transport_fee IS NOT NULL
      AND carrier_name IS NOT NULL AND carrier_reference IS NOT NULL AND quoted_at IS NOT NULL AND quote_expires_at>quoted_at)
    OR (status='cancelled' AND parcel_size IS NULL AND handling_fee IS NULL AND transport_fee IS NULL
      AND carrier_name IS NULL AND carrier_reference IS NULL AND quoted_at IS NULL AND quote_expires_at IS NULL)
  )
);
CREATE INDEX pickup_transport_quotes_buyer_idx ON public.pickup_transport_quotes(customer_id,created_at DESC);
CREATE INDEX pickup_transport_quotes_seller_idx ON public.pickup_transport_quotes(seller_id,created_at DESC);
ALTER TABLE public.pickup_transport_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_transport_quotes FROM PUBLIC,anon,authenticated,service_role;
COMMENT ON TABLE public.pickup_transport_quotes IS
  'Seller-declared carrier cost plus latest accepted handling fee. No verified carrier API or markup. Quote is not a purchase or payment authorization.';

-- Authoritative cart validation and canonical item snapshot (no client price).
-- Internal only: all products must be approved, available and from one non-food seller.
CREATE FUNCTION public.pickup_quote_cart(_items jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_item jsonb; v_id uuid; v_qty integer; v_product record; v_seller uuid; v_items jsonb:='[]'::jsonb; v_ids uuid[]:=ARRAY[]::uuid[];
BEGIN
  IF _items IS NULL OR jsonb_typeof(_items)<>'array' THEN RAISE EXCEPTION 'Invalid quote cart'; END IF;
  IF jsonb_array_length(_items) NOT BETWEEN 1 AND 30 THEN RAISE EXCEPTION 'Quote cart must contain 1 to 30 products'; END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(_items) LOOP
    IF jsonb_typeof(v_item)<>'object' OR v_item->>'product_id' IS NULL
      OR COALESCE(v_item->>'qty','') !~ '^[0-9]{1,2}$' THEN RAISE EXCEPTION 'Invalid quote item'; END IF;
    v_id:=(v_item->>'product_id')::uuid; v_qty:=(v_item->>'qty')::integer;
    IF v_qty NOT BETWEEN 1 AND 99 OR v_id=ANY(v_ids) THEN RAISE EXCEPTION 'Invalid or duplicate quote item'; END IF;
    SELECT p.id,p.seller_id,p.name,p.stock,p.approval_status INTO v_product FROM public.products p WHERE p.id=v_id;
    IF NOT FOUND OR v_product.seller_id IS NULL OR v_product.approval_status<>'approved' OR v_product.stock<v_qty THEN
      RAISE EXCEPTION 'Quote product is unavailable';
    END IF;
    IF v_seller IS NULL THEN v_seller:=v_product.seller_id;
    ELSIF v_seller<>v_product.seller_id THEN RAISE EXCEPTION 'Partner pickup requires one seller per quote'; END IF;
    v_ids:=array_append(v_ids,v_id);
    v_items:=v_items||jsonb_build_array(jsonb_build_object('product_id',v_id,'qty',v_qty,'name',v_product.name));
  END LOOP;
  IF NOT public.is_approved_seller(v_seller) THEN RAISE EXCEPTION 'Seller unavailable'; END IF;
  IF EXISTS(SELECT 1 FROM public.food_seller_settings WHERE seller_id=v_seller AND is_food_seller) THEN
    RAISE EXCEPTION 'Food orders are not supported by partner pickup quotes';
  END IF;
  SELECT jsonb_agg(value ORDER BY value->>'product_id') INTO v_items FROM jsonb_array_elements(v_items);
  RETURN jsonb_build_object('seller_id',v_seller,'items',v_items);
END $$;

-- Only approved stations with a currently active, mutually accepted agreement.
-- Return no private seller or station staff details.
CREATE FUNCTION public.pickup_quote_options(_items jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_cart jsonb; v_seller uuid; v_rows jsonb; v_enabled boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT quote_requests_enabled INTO v_enabled FROM public.pickup_settings WHERE id=true;
  IF NOT COALESCE(v_enabled,false) THEN RETURN jsonb_build_object('enabled',false,'stations','[]'::jsonb); END IF;
  v_cart:=public.pickup_quote_cart(_items); v_seller:=(v_cart->>'seller_id')::uuid;
  IF v_seller=auth.uid() THEN RAISE EXCEPTION 'Independent customer account required'; END IF;
  SELECT COALESCE(jsonb_agg(x.data ORDER BY x.name,x.id),'[]'::jsonb) INTO v_rows FROM (
    SELECT s.id,s.business_name AS name,jsonb_build_object('station_id',s.id,'station_code',s.station_code,
      'station_name',s.business_name,'town',s.town,'region',s.region,'address',s.physical_address,
      'small_fee',a.small_parcel_fee,'medium_fee',a.medium_parcel_fee,'large_fee',a.large_parcel_fee) AS data
    FROM public.seller_pickup_partnerships p JOIN public.pickup_stations s ON s.id=p.station_id
    JOIN LATERAL (
      SELECT o.* FROM public.pickup_partnership_offers o
      JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id AND d.decision='accepted'
      WHERE o.partnership_id=p.id ORDER BY o.version_number DESC LIMIT 1
    ) a ON true
    WHERE p.seller_id=v_seller AND p.status='active' AND s.status='approved'
      AND 'parcel_collection'=ANY(s.collection_services)
      AND NOT public.is_pickup_member(s.id)
    ORDER BY s.business_name,s.id LIMIT 50
  ) x;
  RETURN jsonb_build_object('enabled',true,'stations',v_rows);
END $$;

-- Buyer explicitly requests a transport quote for the selected station/cart.
CREATE FUNCTION public.pickup_request_transport_quote(_station_id uuid,_items jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_cart jsonb; v_seller uuid; v_p uuid; v_offer uuid; v_id uuid; v_now timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_settings WHERE id=true AND quote_requests_enabled) THEN RAISE EXCEPTION 'Partner pickup quotes are disabled'; END IF;
  -- Serialize each buyer's request limits, even when they request different stations.
  PERFORM pg_advisory_xact_lock(hashtextextended('pickup-quote:'||auth.uid()::text,0));
  v_cart:=public.pickup_quote_cart(_items); v_seller:=(v_cart->>'seller_id')::uuid;
  PERFORM 1 FROM public.pickup_stations WHERE id=_station_id AND status='approved' AND 'parcel_collection'=ANY(collection_services) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station unavailable'; END IF;
  IF v_seller=auth.uid() OR public.is_pickup_member(_station_id) THEN RAISE EXCEPTION 'Independent customer account required'; END IF;
  PERFORM 1 FROM public.seller_profiles WHERE user_id=v_seller AND status='approved' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Seller unavailable'; END IF;
  SELECT id INTO v_p FROM public.seller_pickup_partnerships WHERE seller_id=v_seller AND station_id=_station_id AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active partnership required'; END IF;
  SELECT o.id INTO v_offer FROM public.pickup_partnership_offers o JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id AND d.decision='accepted'
    WHERE o.partnership_id=v_p ORDER BY o.version_number DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Accepted pickup fees required'; END IF;
  v_now:=clock_timestamp();
  SELECT id INTO v_id FROM public.pickup_transport_quotes q
    WHERE q.customer_id=auth.uid() AND q.station_id=_station_id AND q.accepted_offer_id=v_offer
      AND q.items=v_cart->'items' AND ((q.status='requested' AND q.request_expires_at>v_now) OR (q.status='quoted' AND q.quote_expires_at>v_now))
    ORDER BY q.created_at DESC LIMIT 1;
  IF FOUND THEN RETURN v_id; END IF;
  IF (SELECT count(*) FROM public.pickup_transport_quotes WHERE customer_id=auth.uid() AND created_at>v_now-interval '1 hour')>=5 THEN
    RAISE EXCEPTION 'Quote request limit reached; try later'; END IF;
  IF (SELECT count(*) FROM public.pickup_transport_quotes WHERE customer_id=auth.uid() AND status='requested' AND request_expires_at>v_now)>=5 THEN
    RAISE EXCEPTION 'Too many open quote requests'; END IF;
  INSERT INTO public.pickup_transport_quotes(customer_id,seller_id,station_id,partnership_id,accepted_offer_id,items,created_at,request_expires_at)
    VALUES(auth.uid(),v_seller,_station_id,v_p,v_offer,v_cart->'items',v_now,v_now+interval '24 hours') RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Seller responds once, with carrier cost and quote/reference (not a markup).
-- Handling fee is looked up from the accepted version; never accepted as input.
CREATE FUNCTION public.pickup_answer_transport_quote(_quote_id uuid,_decision text,_parcel_size text DEFAULT NULL,
  _transport_fee numeric DEFAULT NULL,_carrier_name text DEFAULT NULL,_carrier_reference text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_q public.pickup_transport_quotes%ROWTYPE; v_offer public.pickup_partnership_offers%ROWTYPE; v_now timestamptz; v_fee numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_settings WHERE id=true AND quote_requests_enabled) THEN RAISE EXCEPTION 'Partner pickup quotes are disabled'; END IF;
  IF _decision IS NULL OR _decision NOT IN ('quote','decline') THEN RAISE EXCEPTION 'Invalid quote decision'; END IF;
  SELECT * INTO v_q FROM public.pickup_transport_quotes WHERE id=_quote_id AND seller_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=v_q.station_id AND status='approved' AND 'parcel_collection'=ANY(collection_services) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station unavailable'; END IF;
  PERFORM 1 FROM public.seller_profiles WHERE user_id=auth.uid() AND status='approved' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Seller unavailable'; END IF;
  PERFORM 1 FROM public.seller_pickup_partnerships WHERE id=v_q.partnership_id AND station_id=v_q.station_id AND seller_id=auth.uid() AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active partnership required'; END IF;
  SELECT * INTO v_q FROM public.pickup_transport_quotes WHERE id=_quote_id AND seller_id=auth.uid() FOR UPDATE;
  v_now:=clock_timestamp();
  IF v_q.status<>'requested' OR v_q.request_expires_at<=v_now THEN RAISE EXCEPTION 'Quote request closed or expired'; END IF;
  IF _decision='decline' THEN UPDATE public.pickup_transport_quotes SET status='declined' WHERE id=_quote_id; RETURN 'declined'; END IF;
  SELECT o.* INTO v_offer FROM public.pickup_partnership_offers o JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id AND d.decision='accepted'
    WHERE o.partnership_id=v_q.partnership_id ORDER BY o.version_number DESC LIMIT 1;
  IF NOT FOUND OR v_offer.id<>v_q.accepted_offer_id THEN RAISE EXCEPTION 'Handling agreement changed; request a fresh quote'; END IF;
  IF _parcel_size IS NULL OR _parcel_size NOT IN ('small','medium','large') THEN RAISE EXCEPTION 'Invalid parcel size'; END IF;
  IF _transport_fee IS NULL OR _transport_fee='NaN'::numeric OR _transport_fee<0 OR _transport_fee>10000 OR _transport_fee<>round(_transport_fee,2)
    OR char_length(trim(COALESCE(_carrier_name,''))) NOT BETWEEN 2 AND 100
    OR char_length(trim(COALESCE(_carrier_reference,''))) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Enter actual carrier cost and quote reference'; END IF;
  IF (public.pickup_quote_cart(v_q.items)->>'seller_id')::uuid<>v_q.seller_id THEN RAISE EXCEPTION 'Cart seller changed'; END IF;
  v_fee:=CASE _parcel_size WHEN 'small' THEN v_offer.small_parcel_fee WHEN 'medium' THEN v_offer.medium_parcel_fee ELSE v_offer.large_parcel_fee END;
  UPDATE public.pickup_transport_quotes SET status='quoted',parcel_size=_parcel_size,handling_fee=v_fee,transport_fee=_transport_fee,
    carrier_name=trim(_carrier_name),carrier_reference=trim(_carrier_reference),quoted_at=v_now,quote_expires_at=v_now+interval '24 hours'
    WHERE id=_quote_id;
  RETURN 'quoted';
END $$;

CREATE FUNCTION public.pickup_cancel_transport_quote(_quote_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_status text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT status INTO v_status FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
  IF v_status='cancelled' THEN RETURN v_status; END IF;
  IF v_status NOT IN ('requested','quoted') THEN RAISE EXCEPTION 'Quote is already closed'; END IF;
  UPDATE public.pickup_transport_quotes SET status='cancelled' WHERE id=_quote_id;
  RETURN 'cancelled';
END $$;

CREATE FUNCTION public.pickup_transport_quote_workspace(_side text DEFAULT 'customer',_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_rows jsonb; v_enabled boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _side IS NULL OR _side NOT IN ('customer','seller') OR _offset IS NULL OR _offset NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'Invalid quote filter'; END IF;
  IF _side='seller' AND NOT public.is_approved_seller(auth.uid()) THEN RAISE EXCEPTION 'Approved seller required'; END IF;
  SELECT quote_requests_enabled INTO v_enabled FROM public.pickup_settings WHERE id=true;
  SELECT COALESCE(jsonb_agg(x.data ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) INTO v_rows FROM (
    SELECT q.id,q.created_at,jsonb_build_object('id',q.id,'items',q.items,'station_name',s.business_name,'station_code',s.station_code,
      'station_town',s.town,'station_region',s.region,'seller_shop_name',sp.shop_name,
      'status',CASE WHEN (q.status='requested' AND q.request_expires_at<=now()) OR (q.status='quoted' AND q.quote_expires_at<=now()) THEN 'expired' ELSE q.status END,
      'created_at',q.created_at,'request_expires_at',q.request_expires_at,'quote_expires_at',q.quote_expires_at,
      'parcel_size',q.parcel_size,'handling_fee',q.handling_fee,'transport_fee',q.transport_fee,
      'delivery_total',q.handling_fee+q.transport_fee,'carrier_name',q.carrier_name,
      'carrier_reference',CASE WHEN _side='seller' THEN q.carrier_reference ELSE NULL END) AS data
    FROM public.pickup_transport_quotes q JOIN public.pickup_stations s ON s.id=q.station_id
    LEFT JOIN public.seller_profiles sp ON sp.user_id=q.seller_id
    WHERE (_side='customer' AND q.customer_id=auth.uid()) OR (_side='seller' AND q.seller_id=auth.uid())
    ORDER BY q.created_at DESC,q.id DESC LIMIT 25 OFFSET _offset
  ) x;
  RETURN jsonb_build_object('enabled',COALESCE(v_enabled,false),'quotes',v_rows);
END $$;

REVOKE EXECUTE ON FUNCTION public.pickup_quote_cart(jsonb),public.pickup_quote_options(jsonb),
  public.pickup_request_transport_quote(uuid,jsonb),public.pickup_answer_transport_quote(uuid,text,text,numeric,text,text),
  public.pickup_cancel_transport_quote(uuid),public.pickup_transport_quote_workspace(text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_quote_options(jsonb),public.pickup_request_transport_quote(uuid,jsonb),
  public.pickup_answer_transport_quote(uuid,text,text,numeric,text,text),public.pickup_cancel_transport_quote(uuid),
  public.pickup_transport_quote_workspace(text,integer) TO authenticated;
COMMIT;
