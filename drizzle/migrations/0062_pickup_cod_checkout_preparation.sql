-- 0062: quote-bound COD preparation and split payment snapshot.
-- This is a short-lived risk reservation only: no order, stock reservation,
-- provider request, parcel, collection or settlement. Keep both COD gates off.
BEGIN;
ALTER TABLE public.pickup_settings ADD COLUMN partner_cod_preparation_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE public.pickup_cod_checkout_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 quote_id uuid NOT NULL UNIQUE REFERENCES public.pickup_transport_quotes(id) ON DELETE RESTRICT,
 customer_id uuid NOT NULL,
 seller_id uuid NOT NULL,
 station_id uuid NOT NULL REFERENCES public.pickup_stations(id) ON DELETE RESTRICT,
 partnership_id uuid NOT NULL REFERENCES public.seller_pickup_partnerships(id) ON DELETE RESTRICT,
 accepted_offer_id uuid NOT NULL REFERENCES public.pickup_partnership_offer_decisions(offer_id) ON DELETE RESTRICT,
 verified_phone text NOT NULL CHECK(length(verified_phone)=12 AND left(verified_phone,3)='233' AND translate(verified_phone,'0123456789','')=''),
 mode text NOT NULL CHECK(mode IN ('transport_prepaid','trusted_full_cod','limited_full_cod')),
 trusted_customer boolean NOT NULL,
 product_subtotal numeric(12,2) NOT NULL CHECK(product_subtotal>=0),
 transport_fee numeric(10,2) NOT NULL CHECK(transport_fee BETWEEN 0 AND 10000),
 handling_fee numeric(10,2) NOT NULL CHECK(handling_fee BETWEEN 0 AND 1000),
 cod_fee numeric(10,2) NOT NULL CHECK(cod_fee BETWEEN 0 AND 1000),
 total numeric(12,2) NOT NULL CHECK(total>0 AND total=product_subtotal+transport_fee+handling_fee+cod_fee),
 upfront numeric(12,2) NOT NULL CHECK(upfront>=0),
 due_at_station numeric(12,2) NOT NULL CHECK(due_at_station>=0 AND upfront+due_at_station=total),
 priced_items jsonb NOT NULL CHECK(jsonb_typeof(priced_items)='array' AND jsonb_array_length(priced_items) BETWEEN 1 AND 30),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,
 cancelled_at timestamptz,
 CHECK(expires_at>created_at AND expires_at<=created_at+interval '15 minutes'),
 CHECK(upfront=CASE WHEN mode='transport_prepaid' THEN transport_fee ELSE 0 END),
 CHECK(cancelled_at IS NULL OR cancelled_at>=created_at)
);
CREATE INDEX pickup_cod_plan_customer_idx ON public.pickup_cod_checkout_plans(customer_id,expires_at);
CREATE INDEX pickup_cod_plan_phone_idx ON public.pickup_cod_checkout_plans(verified_phone,expires_at);
ALTER TABLE public.pickup_cod_checkout_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_cod_checkout_plans FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.pickup_guard_cod_plan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP<>'UPDATE' THEN RAISE EXCEPTION 'COD preparation is immutable'; END IF;
 IF (to_jsonb(NEW)-'cancelled_at') IS DISTINCT FROM (to_jsonb(OLD)-'cancelled_at')
  OR OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL THEN RAISE EXCEPTION 'COD preparation is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pickup_cod_plan_immutable BEFORE UPDATE OR DELETE ON public.pickup_cod_checkout_plans
 FOR EACH ROW EXECUTE FUNCTION public.pickup_guard_cod_plan();
CREATE TRIGGER pickup_cod_plan_no_truncate BEFORE TRUNCATE ON public.pickup_cod_checkout_plans
 FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();

-- Shared private projection. No full phone, customer identity, carrier reference
-- or payment authorization. A plan never represents a placed order.
CREATE FUNCTION public.pickup_cod_plan_projection(_plan_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('plan_id',c.id,'quote_id',c.quote_id,'mode',c.mode,'trusted_customer',c.trusted_customer,
  'product_subtotal',c.product_subtotal,'transport_fee',c.transport_fee,'handling_fee',c.handling_fee,'cod_fee',c.cod_fee,
  'total',c.total,'upfront',c.upfront,'due_at_station',c.due_at_station,'items',c.priced_items,
  'expires_at',c.expires_at,'status',CASE WHEN c.cancelled_at IS NOT NULL THEN 'cancelled'
   WHEN c.expires_at<=clock_timestamp() THEN 'expired' ELSE 'prepared' END,
  'phone_last4',right(c.verified_phone,4),'checkout_enabled',false,'payment_authorized',false)
 FROM public.pickup_cod_checkout_plans c WHERE c.id=_plan_id;
$$;

CREATE FUNCTION public.pickup_prepare_cod_plan(_quote_id uuid,_phone text,_expected_mode text,
 _expected_total numeric,_expected_upfront numeric,_expected_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_q public.pickup_transport_quotes%ROWTYPE; v_plan public.pickup_cod_checkout_plans%ROWTYPE;
 v_phone text; v_review jsonb; v_snap jsonb; v_expected jsonb; v_actual jsonb; v_id uuid; v_now timestamptz; v_expiry timestamptz;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 v_phone:=translate(trim(coalesce(_phone,'')),'+ -()','');
 IF length(v_phone)=10 AND left(v_phone,1)='0' THEN v_phone:='233'||substr(v_phone,2);
 ELSIF length(v_phone)=9 THEN v_phone:='233'||v_phone; END IF;
 IF length(v_phone)<>12 OR left(v_phone,3)<>'233' OR translate(v_phone,'0123456789','')<>'' THEN RAISE EXCEPTION 'Invalid Ghana phone number'; END IF;
 IF _expected_mode IS NULL OR _expected_mode NOT IN ('transport_prepaid','trusted_full_cod','limited_full_cod')
 OR _expected_total IS NULL OR _expected_total='NaN'::numeric OR _expected_total<=0 OR _expected_total>100000
 OR _expected_upfront IS NULL OR _expected_upfront='NaN'::numeric OR _expected_upfront NOT BETWEEN 0 AND 10000
 OR _expected_items IS NULL OR jsonb_typeof(_expected_items)<>'array' OR jsonb_array_length(_expected_items) NOT BETWEEN 1 AND 30
 THEN RAISE EXCEPTION 'Review COD payment plan first'; END IF;
 SELECT * INTO v_q FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
 -- Serializes competing plans for the same account or phone across stations.
 -- Future order conversion must take these same locks and revalidate.
 PERFORM pg_advisory_xact_lock(hashtextextended('pickup-cod-customer:'||auth.uid()::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('pickup-cod-phone:'||v_phone,0));
 PERFORM 1 FROM public.pickup_stations WHERE id=v_q.station_id FOR UPDATE;
 PERFORM 1 FROM public.seller_profiles WHERE user_id=v_q.seller_id FOR SHARE;
 PERFORM 1 FROM public.seller_pickup_partnerships WHERE id=v_q.partnership_id FOR SHARE;
 SELECT * INTO v_q FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
 SELECT jsonb_agg(jsonb_build_object('product_id',value->>'product_id','qty',(value->>'qty')::integer,'price',(value->>'price')::numeric)
 ORDER BY value->>'product_id') INTO v_expected FROM jsonb_array_elements(_expected_items);
 SELECT * INTO v_plan FROM public.pickup_cod_checkout_plans WHERE quote_id=_quote_id;
 IF FOUND THEN
   SELECT jsonb_agg(jsonb_build_object('product_id',value->>'product_id','qty',(value->>'qty')::integer,'price',(value->>'price')::numeric)
    ORDER BY value->>'product_id') INTO v_actual FROM jsonb_array_elements(v_plan.priced_items);
   IF ROW(v_plan.verified_phone,v_plan.mode,v_plan.total,v_plan.upfront,v_actual)
      IS DISTINCT FROM ROW(v_phone,_expected_mode,_expected_total,_expected_upfront,v_expected)
   THEN RAISE EXCEPTION 'COD preparation details are locked; request a fresh quote'; END IF;
   RETURN public.pickup_cod_plan_projection(v_plan.id);
 END IF;
 PERFORM 1 FROM public.pickup_settings WHERE id=true AND cod_enabled AND quote_requests_enabled
  AND partner_cod_preparation_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'COD preparation is disabled'; END IF;
 IF EXISTS(SELECT 1 FROM public.pickup_cod_checkout_plans c WHERE (c.customer_id=auth.uid() OR c.verified_phone=v_phone)
  AND c.cancelled_at IS NULL AND c.expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'An active COD preparation already exists'; END IF;
 PERFORM 1 FROM public.products p WHERE p.id IN (SELECT (value->>'product_id')::uuid FROM jsonb_array_elements(v_q.items))
  ORDER BY p.id FOR UPDATE;
 v_review:=public.pickup_cod_eligibility(_quote_id,v_phone);
 IF (v_review->>'eligible')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'COD eligibility changed: %',coalesce(v_review->>'reason','review'); END IF;
 v_snap:=public.pickup_checkout_snapshot(_quote_id,auth.uid());
 SELECT jsonb_agg(jsonb_build_object('product_id',value->>'product_id','qty',(value->>'qty')::integer,'price',(value->>'price')::numeric)
 ORDER BY value->>'product_id') INTO v_actual FROM jsonb_array_elements(v_snap->'items');
 IF ROW(v_review->>'mode',(v_review->>'total')::numeric,(v_review->>'upfront')::numeric,v_actual)
   IS DISTINCT FROM ROW(_expected_mode,_expected_total,_expected_upfront,v_expected)
 THEN RAISE EXCEPTION 'COD prices or payment split changed; review again'; END IF;
 v_now:=clock_timestamp(); v_expiry:=least(v_now+interval '15 minutes',v_q.quote_expires_at);
 IF v_expiry<=v_now THEN RAISE EXCEPTION 'Quote expired'; END IF;
 INSERT INTO public.pickup_cod_checkout_plans(quote_id,customer_id,seller_id,station_id,partnership_id,accepted_offer_id,verified_phone,
  mode,trusted_customer,product_subtotal,transport_fee,handling_fee,cod_fee,total,upfront,due_at_station,priced_items,created_at,expires_at)
 VALUES(_quote_id,auth.uid(),v_q.seller_id,v_q.station_id,v_q.partnership_id,v_q.accepted_offer_id,v_phone,
  v_review->>'mode',(v_review->>'trusted_customer')::boolean,(v_review->>'product_subtotal')::numeric,
  (v_review->>'transport_fee')::numeric,(v_review->>'handling_fee')::numeric,(v_review->>'cod_fee')::numeric,
  (v_review->>'total')::numeric,(v_review->>'upfront')::numeric,(v_review->>'due_at_station')::numeric,v_snap->'items',v_now,v_expiry)
 RETURNING id INTO v_id;
 RETURN public.pickup_cod_plan_projection(v_id);
END $$;

CREATE FUNCTION public.pickup_customer_cod_plan(_quote_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid; v_enabled boolean;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=auth.uid()) THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
 SELECT id INTO v_id FROM public.pickup_cod_checkout_plans WHERE quote_id=_quote_id AND customer_id=auth.uid();
 SELECT cod_enabled AND quote_requests_enabled AND partner_cod_preparation_enabled INTO v_enabled FROM public.pickup_settings WHERE id=true;
 RETURN jsonb_build_object('preparation_enabled',coalesce(v_enabled,false),'checkout_enabled',false,'plan',public.pickup_cod_plan_projection(v_id));
END $$;

CREATE FUNCTION public.pickup_cancel_cod_plan(_quote_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_c public.pickup_cod_checkout_plans%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 PERFORM 1 FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
 SELECT * INTO v_c FROM public.pickup_cod_checkout_plans WHERE quote_id=_quote_id AND customer_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'COD preparation unavailable'; END IF;
 IF v_c.cancelled_at IS NOT NULL THEN RETURN 'cancelled'; END IF;
 IF v_c.expires_at<=clock_timestamp() THEN RETURN 'expired'; END IF;
 UPDATE public.pickup_cod_checkout_plans SET cancelled_at=clock_timestamp() WHERE id=v_c.id;
 RETURN 'cancelled';
END $$;

-- Prepaid and COD preparations share the same quote lock. No prepaid order
-- while a COD plan is active. A cancelled or expired plan does not block it.
CREATE OR REPLACE FUNCTION public.pickup_prepare_quoted_order(_customer_id uuid,_quote_id uuid,_expected_total numeric,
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
  IF EXISTS(SELECT 1 FROM public.pickup_cod_checkout_plans c WHERE c.quote_id=_quote_id AND c.cancelled_at IS NULL AND c.expires_at>clock_timestamp()) THEN
    RAISE EXCEPTION 'Cancel the active COD preparation before starting prepaid checkout';
  END IF;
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


-- Cancelling the quotation also closes any preparation in the same transaction.
CREATE OR REPLACE FUNCTION public.pickup_cancel_transport_quote(_quote_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_status text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT status INTO v_status FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE quote_id=_quote_id) THEN RAISE EXCEPTION 'Quote is assigned to an order; manage the order instead'; END IF;
 IF v_status='cancelled' THEN RETURN v_status; END IF;
 IF v_status NOT IN ('requested','quoted') THEN RAISE EXCEPTION 'Quote is already closed'; END IF;
 UPDATE public.pickup_cod_checkout_plans SET cancelled_at=clock_timestamp() WHERE quote_id=_quote_id AND cancelled_at IS NULL AND expires_at>clock_timestamp();
 UPDATE public.pickup_transport_quotes SET status='cancelled' WHERE id=_quote_id;
 RETURN 'cancelled';
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_guard_cod_plan(),public.pickup_cod_plan_projection(uuid),
 public.pickup_prepare_cod_plan(uuid,text,text,numeric,numeric,jsonb),public.pickup_customer_cod_plan(uuid),public.pickup_cancel_cod_plan(uuid),
 public.pickup_prepare_quoted_order(uuid,uuid,numeric,jsonb,text,text),public.pickup_cancel_transport_quote(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_prepare_cod_plan(uuid,text,text,numeric,numeric,jsonb),public.pickup_customer_cod_plan(uuid),
 public.pickup_cancel_cod_plan(uuid),public.pickup_cancel_transport_quote(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_prepare_quoted_order(uuid,uuid,numeric,jsonb,text,text) TO service_role;
COMMENT ON TABLE public.pickup_cod_checkout_plans IS 'Short-lived quote-bound COD risk preparation, not an order or inventory reservation. No payment authorization; conversion must revalidate and reserve stock atomically.';
COMMIT;
