-- 0063: atomic COD order creation and separate upfront reservation.
-- No provider submission, full-paid state, parcel creation, or COD handover.
BEGIN;
ALTER TABLE public.pickup_settings ADD COLUMN partner_cod_upfront_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.pickup_order_assignments ADD COLUMN cod_fee numeric(10,2) NOT NULL DEFAULT 0 CHECK(cod_fee BETWEEN 0 AND 1000);
-- Replace only the existing total equation (generated constraint name varies).
DO $$
DECLARE v_name text; v_count integer;
BEGIN
 SELECT count(*),min(conname::text) INTO v_count,v_name FROM pg_constraint
 WHERE conrelid='public.pickup_order_assignments'::regclass AND contype='c'
 AND pg_get_constraintdef(oid) LIKE '%order_total =%product_subtotal%handling_fee%transport_fee%';
 IF v_count<>1 THEN RAISE EXCEPTION 'Expected exactly one original assignment total equation'; END IF;
 EXECUTE format('ALTER TABLE public.pickup_order_assignments DROP CONSTRAINT %I',v_name);
END $$;
ALTER TABLE public.pickup_order_assignments ADD CONSTRAINT pickup_assignment_total_with_cod
 CHECK(order_total>0 AND order_total=product_subtotal+handling_fee+transport_fee+cod_fee);
CREATE TABLE public.pickup_cod_orders (
 order_id uuid PRIMARY KEY REFERENCES public.pickup_order_assignments(order_id) ON DELETE RESTRICT,
 plan_id uuid NOT NULL UNIQUE REFERENCES public.pickup_cod_checkout_plans(id) ON DELETE RESTRICT,
 customer_id uuid NOT NULL,
 verified_phone text NOT NULL,
 upfront numeric(12,2) NOT NULL CHECK(upfront>=0),
 due_at_station numeric(12,2) NOT NULL CHECK(due_at_station>=0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX pickup_cod_orders_phone_idx ON public.pickup_cod_orders(verified_phone);
CREATE INDEX pickup_cod_orders_customer_idx ON public.pickup_cod_orders(customer_id);
CREATE TABLE public.pickup_cod_upfront_requests (
 order_id uuid PRIMARY KEY REFERENCES public.pickup_cod_orders(order_id) ON DELETE RESTRICT,
 reference text NOT NULL UNIQUE CHECK(char_length(reference) BETWEEN 10 AND 80),
 amount numeric(12,2) NOT NULL CHECK(amount>0 AND amount<=10000),
 channel text NOT NULL CHECK(channel IN ('MTN','TELECEL','AT')),
 payer text NOT NULL CHECK(length(payer)=10 AND left(payer,1)='0' AND translate(payer,'0123456789','')=''),
 reserved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.pickup_cod_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_cod_upfront_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_cod_orders,public.pickup_cod_upfront_requests FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER pickup_cod_order_immutable BEFORE UPDATE OR DELETE ON public.pickup_cod_orders
 FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_cod_order_no_truncate BEFORE TRUNCATE ON public.pickup_cod_orders
 FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_cod_upfront_immutable BEFORE UPDATE OR DELETE ON public.pickup_cod_upfront_requests
 FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_cod_upfront_no_truncate BEFORE TRUNCATE ON public.pickup_cod_upfront_requests
 FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();

CREATE OR REPLACE FUNCTION public.pickup_cod_plan_projection(_plan_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('plan_id',c.id,'quote_id',c.quote_id,'mode',c.mode,'trusted_customer',c.trusted_customer,
  'product_subtotal',c.product_subtotal,'transport_fee',c.transport_fee,'handling_fee',c.handling_fee,'cod_fee',c.cod_fee,
  'total',c.total,'upfront',c.upfront,'due_at_station',c.due_at_station,'items',c.priced_items,
  'expires_at',c.expires_at,'order_id',b.order_id,'status',CASE WHEN b.order_id IS NOT NULL THEN 'converted' WHEN c.cancelled_at IS NOT NULL THEN 'cancelled'
   WHEN c.expires_at<=clock_timestamp() THEN 'expired' ELSE 'prepared' END,
  'phone_last4',right(c.verified_phone,4),'checkout_enabled',false,'payment_authorized',false)
 FROM public.pickup_cod_checkout_plans c LEFT JOIN public.pickup_cod_orders b ON b.plan_id=c.id WHERE c.id=_plan_id;
$$;


CREATE OR REPLACE FUNCTION public.pickup_cancel_cod_plan(_quote_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_c public.pickup_cod_checkout_plans%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 PERFORM 1 FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
 SELECT * INTO v_c FROM public.pickup_cod_checkout_plans WHERE quote_id=_quote_id AND customer_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'COD preparation unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM public.pickup_cod_orders WHERE plan_id=v_c.id) THEN RAISE EXCEPTION 'COD plan converted; manage the order instead'; END IF;
 IF v_c.cancelled_at IS NOT NULL THEN RETURN 'cancelled'; END IF;
 IF v_c.expires_at<=clock_timestamp() THEN RETURN 'expired'; END IF;
 UPDATE public.pickup_cod_checkout_plans SET cancelled_at=clock_timestamp() WHERE id=v_c.id;
 RETURN 'cancelled';
END $$;


-- Actual order conversion: the original plan is frozen, but all policy,
-- verification, pricing and stock checks are repeated under locks.
CREATE FUNCTION public.pickup_convert_cod_plan(_plan_id uuid,_delivery_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_plan public.pickup_cod_checkout_plans%ROWTYPE; v_q public.pickup_transport_quotes%ROWTYPE;
 v_s public.pickup_stations%ROWTYPE; v_existing uuid; v_order uuid; v_review jsonb; v_snap jsonb;
 v_expected jsonb; v_actual jsonb; v_count integer;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT * INTO v_plan FROM public.pickup_cod_checkout_plans WHERE id=_plan_id AND customer_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'COD preparation unavailable'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('pickup-cod-customer:'||auth.uid()::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('pickup-cod-phone:'||v_plan.verified_phone,0));
 SELECT * INTO v_s FROM public.pickup_stations WHERE id=v_plan.station_id FOR UPDATE;
 PERFORM 1 FROM public.seller_profiles WHERE user_id=v_plan.seller_id FOR SHARE;
 PERFORM 1 FROM public.seller_pickup_partnerships WHERE id=v_plan.partnership_id FOR SHARE;
 SELECT * INTO v_q FROM public.pickup_transport_quotes WHERE id=v_plan.quote_id AND customer_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
 SELECT * INTO v_plan FROM public.pickup_cod_checkout_plans WHERE id=_plan_id AND customer_id=auth.uid() FOR UPDATE;
 SELECT order_id INTO v_existing FROM public.pickup_cod_orders WHERE plan_id=_plan_id;
 IF FOUND THEN RETURN jsonb_build_object('order_id',v_existing,'already_created',true,'payment_authorized',false); END IF;
 PERFORM 1 FROM public.pickup_settings WHERE id=true AND cod_enabled AND quote_requests_enabled
  AND partner_cod_preparation_enabled AND partner_cod_checkout_enabled AND parcel_operations_enabled
  AND collection_verification_enabled AND verification_method='otp' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'COD order conversion is disabled'; END IF;
 IF v_plan.cancelled_at IS NOT NULL OR v_plan.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'COD preparation is no longer current'; END IF;
 IF EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE quote_id=v_plan.quote_id) THEN RAISE EXCEPTION 'Quote already assigned'; END IF;
 IF EXISTS(SELECT 1 FROM public.pickup_cod_orders b JOIN public.orders o ON o.id=b.order_id
   WHERE (b.customer_id=auth.uid() OR b.verified_phone=v_plan.verified_phone)
   AND (o.status IS NULL OR o.status NOT IN ('cancelled','delivered','completed') OR
    (o.status IN ('delivered','completed') AND o.payment_status IS DISTINCT FROM 'paid')))
 THEN RAISE EXCEPTION 'Unresolved COD order exists'; END IF;
 IF char_length(trim(coalesce(_delivery_name,''))) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'Invalid collection contact'; END IF;
 PERFORM 1 FROM public.products p WHERE p.id IN (SELECT (value->>'product_id')::uuid FROM jsonb_array_elements(v_plan.priced_items))
 ORDER BY p.id FOR UPDATE;
 v_review:=public.pickup_cod_eligibility(v_plan.quote_id,v_plan.verified_phone);
 IF (v_review->>'eligible')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'COD eligibility changed: %',coalesce(v_review->>'reason','review'); END IF;
 v_snap:=public.pickup_checkout_snapshot(v_plan.quote_id,auth.uid());
 SELECT jsonb_agg(jsonb_build_object('product_id',value->>'product_id','qty',(value->>'qty')::integer,'price',(value->>'price')::numeric)
 ORDER BY value->>'product_id') INTO v_actual FROM jsonb_array_elements(v_snap->'items');
 SELECT jsonb_agg(jsonb_build_object('product_id',value->>'product_id','qty',(value->>'qty')::integer,'price',(value->>'price')::numeric)
 ORDER BY value->>'product_id') INTO v_expected FROM jsonb_array_elements(v_plan.priced_items);
 IF ROW(v_review->>'mode',(v_review->>'total')::numeric,(v_review->>'upfront')::numeric,(v_review->>'due_at_station')::numeric,
   (v_review->>'cod_fee')::numeric,(v_review->>'handling_fee')::numeric,(v_review->>'transport_fee')::numeric,
   v_q.accepted_offer_id,v_q.seller_id,v_q.station_id,v_q.partnership_id,v_actual)
 IS DISTINCT FROM ROW(v_plan.mode,v_plan.total,v_plan.upfront,v_plan.due_at_station,v_plan.cod_fee,v_plan.handling_fee,v_plan.transport_fee,
   v_plan.accepted_offer_id,v_plan.seller_id,v_plan.station_id,v_plan.partnership_id,v_expected)
 THEN RAISE EXCEPTION 'COD plan changed; request a fresh quotation'; END IF;
 SELECT sum((value->>'qty')::integer) INTO v_count FROM jsonb_array_elements(v_snap->'items');
 INSERT INTO public.orders(user_id,total,item_count,status,payment_status,payment_method,delivery_name,delivery_phone,
  delivery_region,delivery_city,delivery_address,delivery_type,pickup_station,shipping_fee,discount,store_credit_applied)
 VALUES(auth.uid(),v_plan.total,v_count,'pending_payment','pending','cod',trim(_delivery_name),'0'||substr(v_plan.verified_phone,4),
  v_s.region,v_s.town,v_s.physical_address,'pickup',left(v_s.business_name||' ('||v_s.station_code||')',200),
  v_plan.handling_fee+v_plan.transport_fee+v_plan.cod_fee,0,0) RETURNING id INTO v_order;
 INSERT INTO public.order_items(order_id,product_id,name,price,old_price,image_url,qty,seller_id)
 SELECT v_order,(value->>'product_id')::uuid,value->>'name',(value->>'price')::numeric,(value->>'old_price')::numeric,
  value->>'image_url',(value->>'qty')::integer,v_plan.seller_id FROM jsonb_array_elements(v_snap->'items');
 IF EXISTS(SELECT 1 FROM public.order_items WHERE order_id=v_order AND seller_id IS DISTINCT FROM v_plan.seller_id)
 THEN RAISE EXCEPTION 'Order seller assignment mismatch'; END IF;
 INSERT INTO public.pickup_order_assignments(order_id,quote_id,customer_id,seller_id,station_id,partnership_id,accepted_offer_id,
  parcel_size,handling_fee,transport_fee,cod_fee,product_subtotal,order_total,station_snapshot,priced_items)
 VALUES(v_order,v_q.id,auth.uid(),v_plan.seller_id,v_plan.station_id,v_plan.partnership_id,v_plan.accepted_offer_id,v_q.parcel_size,
  v_plan.handling_fee,v_plan.transport_fee,v_plan.cod_fee,v_plan.product_subtotal,v_plan.total,
  jsonb_build_object('station_code',v_s.station_code,'name',v_s.business_name,'address',v_s.physical_address,'town',v_s.town,'region',v_s.region),v_snap->'items');
 INSERT INTO public.pickup_cod_orders(order_id,plan_id,customer_id,verified_phone,upfront,due_at_station)
 VALUES(v_order,v_plan.id,auth.uid(),v_plan.verified_phone,v_plan.upfront,v_plan.due_at_station);
 RETURN jsonb_build_object('order_id',v_order,'already_created',false,'payment_authorized',false);
END $$;

-- A COD order is deliberately quarantined until dedicated financial/custody
-- transitions exist. Ordinary COD and ordinary online orders are unchanged.
CREATE FUNCTION public.pickup_guard_cod_order_pending()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pickup_cod_orders WHERE order_id=OLD.id) THEN RETURN NEW; END IF;
 IF NEW.payment_reference IS DISTINCT FROM OLD.payment_reference OR NEW.amount_paid IS DISTINCT FROM OLD.amount_paid
 OR NEW.payment_status IS DISTINCT FROM OLD.payment_status OR NEW.refund_status IS DISTINCT FROM OLD.refund_status
 OR (NEW.status IS DISTINCT FROM OLD.status AND NOT(OLD.status='pending_payment' AND NEW.status='cancelled'
  AND NOT EXISTS(SELECT 1 FROM public.pickup_cod_upfront_requests WHERE order_id=OLD.id)))
 THEN RAISE EXCEPTION 'COD order requires dedicated payment or reconciliation workflow'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ac_pickup_guard_cod_order_pending BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.pickup_guard_cod_order_pending();
CREATE FUNCTION public.pickup_guard_cod_parcel_pending()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.pickup_cod_orders WHERE order_id=NEW.order_id) THEN RAISE EXCEPTION 'COD parcel operations are not enabled'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER aa_pickup_guard_cod_parcel_pending BEFORE INSERT ON public.pickup_parcels FOR EACH ROW EXECUTE FUNCTION public.pickup_guard_cod_parcel_pending();

-- Service-only record reservation. NEVER returns permission to submit a
-- provider call. A later verified-payment/OTP migration must authorize it.
-- The reference is intentionally NOT written to orders.payment_reference.
CREATE FUNCTION public.pickup_reserve_cod_upfront(_customer_id uuid,_order_id uuid,_channel text,_payer text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_c public.pickup_cod_orders%ROWTYPE; v_o public.orders%ROWTYPE; v_a public.pickup_order_assignments%ROWTYPE;
 v_r public.pickup_cod_upfront_requests%ROWTYPE; v_plan public.pickup_cod_checkout_plans%ROWTYPE; v_num text; v_ref text;
BEGIN
 SELECT * INTO v_c FROM public.pickup_cod_orders WHERE order_id=_order_id AND customer_id=_customer_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'COD order unavailable'; END IF;
 SELECT * INTO v_a FROM public.pickup_order_assignments WHERE order_id=_order_id;
 PERFORM 1 FROM public.pickup_stations WHERE id=v_a.station_id FOR UPDATE;
 PERFORM 1 FROM public.seller_profiles WHERE user_id=v_a.seller_id FOR SHARE;
 PERFORM 1 FROM public.seller_pickup_partnerships WHERE id=v_a.partnership_id FOR SHARE;
 SELECT * INTO v_o FROM public.orders WHERE id=_order_id AND user_id=_customer_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'COD order unavailable'; END IF;
 SELECT * INTO v_r FROM public.pickup_cod_upfront_requests WHERE order_id=_order_id;
 IF FOUND THEN RETURN jsonb_build_object('order_id',_order_id,'reference',v_r.reference,'amount',v_r.amount,'should_submit',false,'already_reserved',true); END IF;
 PERFORM 1 FROM public.pickup_settings WHERE id=true AND cod_enabled AND partner_cod_checkout_enabled AND partner_cod_upfront_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'COD upfront reservation is disabled'; END IF;
 IF v_c.upfront=0 THEN RETURN jsonb_build_object('order_id',_order_id,'amount',0,'should_submit',false,'already_reserved',false); END IF;
 IF v_o.status IS DISTINCT FROM 'pending_payment' OR v_o.payment_status IS DISTINCT FROM 'pending' OR v_o.payment_method IS DISTINCT FROM 'cod'
 OR v_o.total IS DISTINCT FROM v_a.order_total OR v_c.upfront+v_c.due_at_station IS DISTINCT FROM v_o.total
 OR v_o.payment_reference IS NOT NULL OR coalesce(v_o.amount_paid,0)<>0 OR v_o.store_credit_applied IS DISTINCT FROM 0::numeric
 THEN RAISE EXCEPTION 'COD order requires review'; END IF;
 SELECT * INTO v_plan FROM public.pickup_cod_checkout_plans WHERE id=v_c.plan_id;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.pickup_stations s WHERE s.id=v_a.station_id AND s.status='approved'
    AND 'parcel_collection'=ANY(s.collection_services) AND 'cod_collection'=ANY(s.collection_services))
 OR NOT public.is_approved_seller(v_a.seller_id)
 OR NOT EXISTS(SELECT 1 FROM public.seller_pickup_partnerships p WHERE p.id=v_a.partnership_id
    AND p.seller_id=v_a.seller_id AND p.station_id=v_a.station_id AND p.status='active')
 OR NOT EXISTS(SELECT 1 FROM public.pickup_cod_policies p WHERE p.partnership_id=v_a.partnership_id
    AND p.accepted_offer_id=v_a.accepted_offer_id AND p.mode=v_plan.mode AND p.maximum_total>=v_a.order_total)
 OR v_a.accepted_offer_id IS DISTINCT FROM (SELECT o.id FROM public.pickup_partnership_offers o
    JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id WHERE o.partnership_id=v_a.partnership_id
    AND d.decision='accepted' ORDER BY o.version_number DESC LIMIT 1)
 OR NOT EXISTS(SELECT 1 FROM public.phone_verifications v WHERE v.user_id=_customer_id AND v.phone=v_c.verified_phone
    AND v.verified_at>=now()-interval '24 hours' AND v.verified_at<=now())
 OR EXISTS(SELECT 1 FROM public.phone_verifications v WHERE v.user_id<>_customer_id AND v.phone=v_c.verified_phone
    AND v.verified_at>=now()-interval '24 hours' AND v.verified_at<=now())
 OR EXISTS(SELECT 1 FROM public.order_issues i JOIN public.orders o ON o.id=i.order_id WHERE o.user_id=_customer_id AND i.status='open')
 THEN RAISE EXCEPTION 'COD order requires eligibility review'; END IF;
 v_num:=translate(trim(coalesce(_payer,'')),'+ -()','');
 IF length(v_num)=12 AND left(v_num,3)='233' THEN v_num:='0'||substr(v_num,4); END IF;
 IF _channel IS NULL OR _channel NOT IN ('MTN','TELECEL','AT') OR length(v_num)<>10 OR left(v_num,1)<>'0'
 OR translate(v_num,'0123456789','')<>'' OR '233'||substr(v_num,2) IS DISTINCT FROM v_c.verified_phone
 THEN RAISE EXCEPTION 'Use the verified COD phone and a valid network'; END IF;
 v_ref:='KVC-'||replace(gen_random_uuid()::text,'-','');
 INSERT INTO public.pickup_cod_upfront_requests(order_id,reference,amount,channel,payer)
 VALUES(_order_id,v_ref,v_c.upfront,_channel,v_num);
 RETURN jsonb_build_object('order_id',_order_id,'reference',v_ref,'amount',v_c.upfront,'should_submit',false,'already_reserved',false);
END $$;

CREATE FUNCTION public.pickup_customer_cod_order(_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_c public.pickup_cod_orders%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.orders WHERE id=_order_id AND user_id=auth.uid()) THEN RAISE EXCEPTION 'Order unavailable'; END IF;
 SELECT * INTO v_c FROM public.pickup_cod_orders WHERE order_id=_order_id AND customer_id=auth.uid();
 IF NOT FOUND THEN RETURN jsonb_build_object('partner_cod',false); END IF;
 RETURN jsonb_build_object('partner_cod',true,'upfront',v_c.upfront,'due_at_station',v_c.due_at_station,
  'request_reserved',EXISTS(SELECT 1 FROM public.pickup_cod_upfront_requests WHERE order_id=_order_id),
  'payment_authorized',false,'dispatch_authorized',false);
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_cod_plan_projection(uuid),public.pickup_cancel_cod_plan(uuid),
 public.pickup_convert_cod_plan(uuid,text),public.pickup_guard_cod_order_pending(),public.pickup_guard_cod_parcel_pending(),
 public.pickup_reserve_cod_upfront(uuid,uuid,text,text),public.pickup_customer_cod_order(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_cancel_cod_plan(uuid),public.pickup_convert_cod_plan(uuid,text),public.pickup_customer_cod_order(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_reserve_cod_upfront(uuid,uuid,text,text) TO service_role;
COMMIT;
