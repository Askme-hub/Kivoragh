-- Phase 5C: single-use, atomic partner checkout preparation.
-- No provider call, paid-state mutation, parcel creation or settlement here.
-- Do not enable checkout until payment recovery, cancellation and fulfillment
-- guards have been integrated and tested. Existing checkout is unchanged.
BEGIN;
ALTER TABLE public.pickup_settings ADD COLUMN partner_checkout_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE public.pickup_order_assignments (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE RESTRICT,
  quote_id uuid NOT NULL UNIQUE REFERENCES public.pickup_transport_quotes(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  station_id uuid NOT NULL REFERENCES public.pickup_stations(id) ON DELETE RESTRICT,
  partnership_id uuid NOT NULL REFERENCES public.seller_pickup_partnerships(id) ON DELETE RESTRICT,
  accepted_offer_id uuid NOT NULL REFERENCES public.pickup_partnership_offer_decisions(offer_id) ON DELETE RESTRICT,
  parcel_size text NOT NULL CHECK(parcel_size IN ('small','medium','large')),
  handling_fee numeric(10,2) NOT NULL CHECK(handling_fee BETWEEN 0 AND 1000),
  transport_fee numeric(10,2) NOT NULL CHECK(transport_fee BETWEEN 0 AND 10000),
  product_subtotal numeric(12,2) NOT NULL CHECK(product_subtotal>=0),
  order_total numeric(12,2) NOT NULL CHECK(order_total>0 AND order_total=product_subtotal+handling_fee+transport_fee),
  station_snapshot jsonb NOT NULL,
  priced_items jsonb NOT NULL CHECK(jsonb_typeof(priced_items)='array' AND jsonb_array_length(priced_items) BETWEEN 1 AND 30),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.pickup_order_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_order_assignments FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER pickup_assignment_immutable BEFORE UPDATE OR DELETE ON public.pickup_order_assignments
  FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_assignment_no_truncate BEFORE TRUNCATE ON public.pickup_order_assignments
  FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();

-- All product and fee calculations occur in the database. Read authoritative
-- storefront prices, including promotions. Never accept a client unit price.
CREATE FUNCTION public.pickup_checkout_snapshot(_quote_id uuid,_customer_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_q public.pickup_transport_quotes%ROWTYPE; v_s public.pickup_stations%ROWTYPE;
  v_offer public.pickup_partnership_offers%ROWTYPE; v_item jsonb; v_product record;
  v_qty integer; v_subtotal numeric:=0; v_items jsonb:='[]'::jsonb; v_fee numeric;
BEGIN
  SELECT * INTO v_q FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=_customer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
  IF v_q.status<>'quoted' OR v_q.quote_expires_at IS NULL OR v_q.quote_expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'Quote is not current';
  END IF;
  SELECT * INTO v_s FROM public.pickup_stations WHERE id=v_q.station_id AND status='approved' AND 'parcel_collection'=ANY(collection_services);
  IF NOT FOUND THEN RAISE EXCEPTION 'Station unavailable'; END IF;
  IF _customer_id=v_q.seller_id OR EXISTS(SELECT 1 FROM public.pickup_station_members m
     WHERE m.station_id=v_q.station_id AND m.user_id=_customer_id AND m.status='active') THEN
    RAISE EXCEPTION 'Independent customer account required'; END IF;
  IF NOT public.is_approved_seller(v_q.seller_id) THEN RAISE EXCEPTION 'Seller unavailable'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.seller_pickup_partnerships WHERE id=v_q.partnership_id
    AND seller_id=v_q.seller_id AND station_id=v_q.station_id AND status='active') THEN
    RAISE EXCEPTION 'Active partnership required'; END IF;
  SELECT o.* INTO v_offer FROM public.pickup_partnership_offers o
    JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id AND d.decision='accepted'
    WHERE o.partnership_id=v_q.partnership_id ORDER BY o.version_number DESC LIMIT 1;
  IF NOT FOUND OR v_offer.id IS DISTINCT FROM v_q.accepted_offer_id THEN RAISE EXCEPTION 'Handling agreement changed; request a fresh quote'; END IF;
  v_fee:=CASE v_q.parcel_size WHEN 'small' THEN v_offer.small_parcel_fee WHEN 'medium' THEN v_offer.medium_parcel_fee WHEN 'large' THEN v_offer.large_parcel_fee END;
  IF v_fee IS NULL OR v_fee IS DISTINCT FROM v_q.handling_fee THEN RAISE EXCEPTION 'Quoted handling fee mismatch'; END IF;
  IF v_q.transport_fee IS NULL OR v_q.transport_fee='NaN'::numeric OR v_q.transport_fee<0 THEN RAISE EXCEPTION 'Invalid transport fee'; END IF;
  IF EXISTS(SELECT 1 FROM public.food_seller_settings WHERE seller_id=v_q.seller_id AND is_food_seller) THEN
    RAISE EXCEPTION 'Food orders are not supported by partner pickup checkout'; END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_q.items) ORDER BY value->>'product_id' LOOP
    v_qty:=(v_item->>'qty')::integer;
    SELECT p.id,p.name,p.price,p.old_price,p.image_url,p.stock,p.seller_id,p.approval_status,
      p.regular_price,p.price_status,p.promotion_ends_at INTO v_product
      FROM public.storefront_product_prices p WHERE p.id=(v_item->>'product_id')::uuid;
    IF NOT FOUND OR v_product.seller_id IS DISTINCT FROM v_q.seller_id OR v_product.approval_status IS DISTINCT FROM 'approved'
      OR v_product.stock IS NULL OR v_product.stock<v_qty OR v_qty NOT BETWEEN 1 AND 99
      OR v_product.price IS NULL OR v_product.price='NaN'::numeric OR v_product.price<0
      OR v_product.price<>round(v_product.price,2) OR v_product.regular_price IS NULL
      OR v_product.regular_price='NaN'::numeric OR v_product.regular_price<v_product.price
      OR v_product.price_status IS NULL OR v_product.price_status NOT IN ('regular','promotion')
      OR (v_product.price_status='regular' AND v_product.price<>v_product.regular_price)
      OR (v_product.price_status='promotion' AND (v_product.price>=v_product.regular_price OR v_product.promotion_ends_at IS NULL OR v_product.promotion_ends_at<=clock_timestamp()))
      THEN RAISE EXCEPTION 'Product price or availability changed'; END IF;
    v_subtotal:=v_subtotal+v_product.price*v_qty;
    v_items:=v_items||jsonb_build_array(jsonb_build_object('product_id',v_product.id,'name',v_product.name,
      'price',v_product.price,'old_price',v_product.old_price,'image_url',v_product.image_url,'qty',v_qty));
  END LOOP;
  IF jsonb_array_length(v_items)=0 OR v_subtotal+v_fee+v_q.transport_fee<=0 OR v_subtotal+v_fee+v_q.transport_fee>1000000000 THEN
    RAISE EXCEPTION 'Invalid checkout total'; END IF;
  RETURN jsonb_build_object('quote_id',v_q.id,'station_id',v_s.id,'station_code',v_s.station_code,
    'station_name',v_s.business_name,'station_address',v_s.physical_address,'station_town',v_s.town,'station_region',v_s.region,
    'parcel_size',v_q.parcel_size,'product_subtotal',v_subtotal,'handling_fee',v_fee,'transport_fee',v_q.transport_fee,
    'total',v_subtotal+v_fee+v_q.transport_fee,'items',v_items,'quote_expires_at',v_q.quote_expires_at);
END $$;

-- Customer can review a server-calculated total but cannot initiate a payment.
-- Never return another buyer's checkout or a carrier's private reference.
CREATE FUNCTION public.pickup_review_quote_checkout(_quote_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_existing uuid; v_enabled boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=auth.uid()) THEN
    RAISE EXCEPTION 'Quote unavailable'; END IF;
  SELECT order_id INTO v_existing FROM public.pickup_order_assignments WHERE quote_id=_quote_id AND customer_id=auth.uid();
  SELECT partner_checkout_enabled AND quote_requests_enabled INTO v_enabled FROM public.pickup_settings WHERE id=true;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('enabled',COALESCE(v_enabled,false),'order_id',v_existing,'already_prepared',true);
  END IF;
  RETURN public.pickup_checkout_snapshot(_quote_id,auth.uid())||jsonb_build_object('enabled',COALESCE(v_enabled,false),'already_prepared',false);
END $$;

-- Server-only preparation, with explicit customer identity supplied by a future
-- authenticated server handler. Same quote may create at most one order.
-- No public handler is connected in this migration.
-- _expected_items must be the exact reviewed product/quantity/unit-price tuples.
CREATE FUNCTION public.pickup_prepare_quoted_order(_customer_id uuid,_quote_id uuid,_expected_total numeric,
  _expected_items jsonb,_delivery_name text,_delivery_phone text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_q public.pickup_transport_quotes%ROWTYPE; v_snap jsonb; v_existing public.pickup_order_assignments%ROWTYPE;
  v_station public.pickup_stations%ROWTYPE; v_order uuid; v_price_check jsonb; v_expected jsonb; v_count integer;
BEGIN
  IF _customer_id IS NULL THEN RAISE EXCEPTION 'Customer required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_settings WHERE id=true AND partner_checkout_enabled AND quote_requests_enabled
    AND parcel_operations_enabled AND collection_verification_enabled AND verification_method='otp') THEN
    RAISE EXCEPTION 'Partner checkout is disabled'; END IF;
  SELECT * INTO v_q FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=_customer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
  -- Consistent lock order with quote responses and partnership changes.
  PERFORM 1 FROM public.pickup_stations WHERE id=v_q.station_id FOR UPDATE;
  PERFORM 1 FROM public.seller_profiles WHERE user_id=v_q.seller_id FOR SHARE;
  PERFORM 1 FROM public.seller_pickup_partnerships WHERE id=v_q.partnership_id FOR SHARE;
  SELECT * INTO v_q FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=_customer_id FOR UPDATE;
  SELECT * INTO v_existing FROM public.pickup_order_assignments WHERE quote_id=_quote_id;
  IF FOUND THEN
    RETURN jsonb_build_object('order_id',v_existing.order_id,'total',v_existing.order_total,'already_prepared',true);
  END IF;
  IF char_length(trim(COALESCE(_delivery_name,''))) NOT BETWEEN 2 AND 100
    OR char_length(trim(COALESCE(_delivery_phone,''))) NOT BETWEEN 7 AND 20
    OR translate(trim(_delivery_phone),'0123456789+ -()','')<>'' THEN
    RAISE EXCEPTION 'Invalid collection contact'; END IF;
  -- Product rows are locked in stable order before reading current prices.
  PERFORM 1 FROM public.products p WHERE p.id IN (SELECT (value->>'product_id')::uuid FROM jsonb_array_elements(v_q.items))
    ORDER BY p.id FOR UPDATE;
  v_snap:=public.pickup_checkout_snapshot(_quote_id,_customer_id);
  IF _expected_total IS NULL OR _expected_total IS DISTINCT FROM (v_snap->>'total')::numeric THEN
    RAISE EXCEPTION 'Checkout total changed; review quotation again'; END IF;
  IF _expected_items IS NULL OR jsonb_typeof(_expected_items)<>'array' THEN RAISE EXCEPTION 'Review current item prices'; END IF;
  SELECT jsonb_agg(jsonb_build_object('product_id',value->>'product_id','qty',(value->>'qty')::integer,'price',(value->>'price')::numeric)
      ORDER BY value->>'product_id') INTO v_price_check FROM jsonb_array_elements(v_snap->'items');
  SELECT jsonb_agg(jsonb_build_object('product_id',value->>'product_id','qty',(value->>'qty')::integer,'price',(value->>'price')::numeric)
      ORDER BY value->>'product_id') INTO v_expected FROM jsonb_array_elements(_expected_items);
  IF v_expected IS DISTINCT FROM v_price_check THEN RAISE EXCEPTION 'Item prices or quantities changed; review quotation again'; END IF;
  SELECT * INTO v_station FROM public.pickup_stations WHERE id=v_q.station_id;
  SELECT sum((value->>'qty')::integer) INTO v_count FROM jsonb_array_elements(v_snap->'items');
  -- Legacy delivery_type remains pickup for display. The immutable assignment,
  -- not the human-readable pickup_station label, identifies a partner order.
  INSERT INTO public.orders(user_id,total,item_count,status,payment_status,payment_method,
    delivery_name,delivery_phone,delivery_region,delivery_city,delivery_address,delivery_type,pickup_station,
    shipping_fee,discount,store_credit_applied)
  VALUES(_customer_id,(v_snap->>'total')::numeric,v_count,'pending_payment','pending','online',
    trim(_delivery_name),trim(_delivery_phone),v_station.region,v_station.town,v_station.physical_address,'pickup',
    left(v_station.business_name||' ('||v_station.station_code||')',200),v_q.handling_fee+v_q.transport_fee,0,0)
  RETURNING id INTO v_order;
  INSERT INTO public.order_items(order_id,product_id,name,price,old_price,image_url,qty,seller_id)
    SELECT v_order,(value->>'product_id')::uuid,value->>'name',(value->>'price')::numeric,
      (value->>'old_price')::numeric,value->>'image_url',(value->>'qty')::integer,v_q.seller_id
    FROM jsonb_array_elements(v_snap->'items');
  IF EXISTS(SELECT 1 FROM public.order_items WHERE order_id=v_order AND seller_id IS DISTINCT FROM v_q.seller_id) THEN
    RAISE EXCEPTION 'Order seller assignment mismatch'; END IF;
  INSERT INTO public.pickup_order_assignments(order_id,quote_id,customer_id,seller_id,station_id,partnership_id,
    accepted_offer_id,parcel_size,handling_fee,transport_fee,product_subtotal,order_total,station_snapshot,priced_items)
  VALUES(v_order,v_q.id,_customer_id,v_q.seller_id,v_q.station_id,v_q.partnership_id,v_q.accepted_offer_id,
    v_q.parcel_size,v_q.handling_fee,v_q.transport_fee,(v_snap->>'product_subtotal')::numeric,(v_snap->>'total')::numeric,
    jsonb_build_object('station_code',v_station.station_code,'name',v_station.business_name,'address',v_station.physical_address,
      'town',v_station.town,'region',v_station.region),v_snap->'items');
  RETURN jsonb_build_object('order_id',v_order,'total',(v_snap->>'total')::numeric,'already_prepared',false);
END $$;

-- Quote cancellation cannot invalidate an order assignment after checkout.
CREATE OR REPLACE FUNCTION public.pickup_cancel_transport_quote(_quote_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_status text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT status INTO v_status FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE quote_id=_quote_id) THEN
    RAISE EXCEPTION 'Quote is assigned to an order; manage the order instead'; END IF;
  IF v_status='cancelled' THEN RETURN v_status; END IF;
  IF v_status NOT IN ('requested','quoted') THEN RAISE EXCEPTION 'Quote is already closed'; END IF;
  UPDATE public.pickup_transport_quotes SET status='cancelled' WHERE id=_quote_id;
  RETURN 'cancelled';
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_checkout_snapshot(uuid,uuid),public.pickup_review_quote_checkout(uuid),
  public.pickup_prepare_quoted_order(uuid,uuid,numeric,jsonb,text,text),public.pickup_cancel_transport_quote(uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_review_quote_checkout(uuid),public.pickup_cancel_transport_quote(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_prepare_quoted_order(uuid,uuid,numeric,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.pickup_prepare_quoted_order(uuid,uuid,numeric,jsonb,text,text) IS
  'Disabled server-only atomic order preparation. No provider request. No coupon, store credit, COD or food in this initial pathway. Do not release until payment and cancellation lifecycle is complete.';
COMMIT;
