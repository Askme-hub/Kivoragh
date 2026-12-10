-- Phase F4: rollback-only grouped instant order bridge tests.
-- Prefer a staging database with two eligible configured sellers and a separate buyer address.
-- No provider calls, simulated verified receipts, payouts, or permanent commercial writes.
-- This tests order preparation only, not actual payment or fulfillment.
BEGIN;
DO $test$
DECLARE
 v_address record; v_candidate record; v_user uuid; v_address_id uuid;
 v_price jsonb; v_cart jsonb; v_shops jsonb:='[]'; v_sellers uuid[]:=ARRAY[]::uuid[];
 v_products uuid[]:=ARRAY[]::uuid[]; v_quote uuid; v_key uuid:=gen_random_uuid(); v_group uuid;
 v_total numeric:=0; v_review jsonb; v_result jsonb; v_replay jsonb;
 v_before jsonb; v_after jsonb; v_now timestamptz; v_report jsonb:='{}';
 v_count integer; v_sum numeric; v_paid_transport numeric;
 v_rejected boolean;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled AND NOT order_bridge_enabled AND preview_enabled AND confirmation_enabled AND grouped_review_enabled)
 THEN RAISE EXCEPTION 'Required disabled instant checkout gates not found'; END IF;
 IF has_function_privilege('anon','public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)','EXECUTE')
 OR has_function_privilege('authenticated','public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)','EXECUTE')
 OR has_function_privilege('service_role','public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)','EXECUTE')
 THEN RAISE EXCEPTION 'Unreleased order bridge is externally executable'; END IF;
 v_report:=jsonb_build_object('production_gates_closed','PASS','direct_execution_blocked','PASS');
 -- All fixture mutations and test orders are contained in this subtransaction.
 BEGIN
  FOR v_address IN
   SELECT a.id,a.user_id,a.region FROM public.addresses a
   WHERE EXISTS(SELECT 1 FROM public.pickup_stations s WHERE s.status='approved' AND lower(trim(s.region))=lower(trim(a.region)))
   ORDER BY a.id LIMIT 50
  LOOP
   v_user:=v_address.user_id; v_address_id:=v_address.id;
   PERFORM set_config('request.jwt.claim.sub',v_user::text,true);
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_user,'role','authenticated')::text,true);
   IF auth.uid() IS DISTINCT FROM v_user THEN RAISE EXCEPTION 'Test identity unavailable'; END IF;
   v_shops:='[]';v_sellers:=ARRAY[]::uuid[];v_products:=ARRAY[]::uuid[];v_total:=0;
   FOR v_candidate IN
    SELECT p.seller_id,p.station_id,pr.id AS product_id
    FROM public.seller_pickup_partnerships p
    JOIN public.pickup_stations s ON s.id=p.station_id AND s.status='approved' AND 'parcel_collection'=ANY(s.collection_services)
    JOIN public.pickup_instant_transport_rates r ON r.partnership_id=p.id AND r.seller_id=p.seller_id AND r.enabled
    JOIN public.seller_profiles sp ON sp.user_id=p.seller_id AND sp.status='approved'
    JOIN public.pickup_instant_product_profiles pp ON pp.seller_id=p.seller_id AND pp.parcel_size IS NOT NULL
    JOIN public.products pr ON pr.id=pp.product_id AND pr.seller_id=p.seller_id AND pr.approval_status='approved' AND pr.stock>=1
    WHERE p.status='active' AND p.seller_id<>v_user AND s.owner_user_id<>v_user
    AND lower(trim(s.region))=lower(trim(v_address.region))
    AND NOT EXISTS(SELECT 1 FROM public.pickup_station_members m WHERE m.station_id=s.id AND m.user_id=v_user AND m.status='active')
    AND NOT EXISTS(SELECT 1 FROM public.food_seller_settings fs WHERE fs.seller_id=p.seller_id AND fs.is_food_seller)
    AND NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments a JOIN public.orders o ON o.id=a.order_id WHERE a.customer_id=v_user AND a.seller_id=p.seller_id AND o.status='pending_payment' AND o.payment_status='pending')
    ORDER BY p.seller_id,p.station_id,pr.id LIMIT 100
   LOOP
    IF v_candidate.seller_id=ANY(v_sellers) THEN CONTINUE; END IF;
    v_cart:=jsonb_build_array(jsonb_build_object('product_id',v_candidate.product_id,'qty',1));
    IF EXISTS(SELECT 1 FROM public.pickup_transport_quotes t WHERE t.customer_id=v_user AND t.station_id=v_candidate.station_id AND public.pickup_instant_cart_key(t.items)=v_cart AND ((t.status='requested' AND t.request_expires_at>now()) OR (t.status='quoted' AND t.quote_expires_at>now()))) THEN CONTINUE; END IF;
    v_price:=public.pickup_preview_instant_price_v2(v_candidate.station_id,v_address_id,v_cart);
    IF v_price->>'available' IS DISTINCT FROM 'true' THEN CONTINUE; END IF;
    -- Fixture generated from server price authority, not from client-submitted amounts.
    v_now:=clock_timestamp();
    INSERT INTO public.pickup_instant_quotes(customer_id,seller_id,station_id,address_id,product_id,cart_items,price_snapshot,created_at,expires_at)
    VALUES(v_user,v_candidate.seller_id,v_candidate.station_id,v_address_id,v_candidate.product_id,v_cart,v_price-'available',v_now,v_now+interval '15 minutes') RETURNING id INTO v_quote;
    v_shops:=v_shops||jsonb_build_array(jsonb_build_object('seller_id',v_candidate.seller_id,'quote_id',v_quote,'items',v_cart));
    v_sellers:=array_append(v_sellers,v_candidate.seller_id);
    v_products:=array_append(v_products,v_candidate.product_id);
    v_total:=v_total+(v_price->>'total')::numeric;
    EXIT WHEN cardinality(v_sellers)=2;
   END LOOP;
   EXIT WHEN cardinality(v_sellers)=2;
  END LOOP;
  IF cardinality(v_sellers)<>2 THEN
   v_report:=v_report||jsonb_build_object('atomic_order_tests','SKIPPED: two eligible sellers with configured rates and classified products for the same independent customer address were not found');
   RAISE SQLSTATE 'PZ401' USING MESSAGE='Rollback all test fixtures';
  END IF;

  -- Valid request must fail while the gates are disabled.
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_prepare_instant_group(v_key,v_address_id,v_shops,'Rollback test','0240000000',v_total);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Instant order creation disabled' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Disabled gate accepted an order'; END IF;
  v_report:=v_report||jsonb_build_object('disabled_order_gate','PASS');

  -- Temporarily open only within this private uncommitted subtransaction.
  UPDATE public.pickup_instant_policy SET enabled=true,order_bridge_enabled=true WHERE id=true;
  UPDATE public.checkout_group_settings SET grouped_checkout_enabled=true,grouped_prepaid_enabled=true,maximum_sellers=greatest(maximum_sellers,2) WHERE id=true;
  UPDATE public.pickup_settings SET quote_requests_enabled=true,partner_checkout_enabled=true,partner_payment_enabled=true,parcel_operations_enabled=true,collection_verification_enabled=true,verification_method='otp' WHERE id=true;

  v_review:=public.pickup_review_grouped_instant_quotes(v_address_id,v_shops);
  IF (v_review->>'total')::numeric IS DISTINCT FROM v_total THEN RAISE EXCEPTION 'Review total mismatch'; END IF;
  v_paid_transport:=(v_review->>'transport_fee')::numeric;
  SELECT jsonb_object_agg(id::text,stock) INTO v_before FROM public.products WHERE id=ANY(v_products);
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_prepare_instant_group(v_key,v_address_id,v_shops,'Rollback test','0240000000',v_total+0.01);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Price changed' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected OR EXISTS(SELECT 1 FROM public.checkout_groups WHERE customer_id=v_user AND request_key=v_key) THEN RAISE EXCEPTION 'Tampered amount created a group'; END IF;
  v_report:=v_report||jsonb_build_object('tampered_total_rejected','PASS');

  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_prepare_instant_group(v_key,v_address_id,jsonb_build_array(v_shops->0,v_shops->0),'Rollback test','0240000000',v_total);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Quotation unavailable or duplicated' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Duplicate quote accepted'; END IF;
  v_report:=v_report||jsonb_build_object('duplicate_quote_rejected','PASS');

  v_result:=public.pickup_prepare_instant_group(v_key,v_address_id,v_shops,'Rollback test','0240000000',v_total);
  v_group:=(v_result->>'group_id')::uuid;
  IF v_group IS NULL OR v_result->>'already_created' IS DISTINCT FROM 'false' OR (v_result->>'total')::numeric IS DISTINCT FROM v_total THEN RAISE EXCEPTION 'Group creation mismatch'; END IF;
  SELECT count(*),sum(o.total) INTO v_count,v_sum FROM public.checkout_group_orders g JOIN public.orders o ON o.id=g.order_id WHERE g.group_id=v_group AND o.user_id=v_user AND o.status='pending_payment' AND o.payment_status='pending' AND o.payment_method='online';
  IF v_count<>2 OR v_sum IS DISTINCT FROM v_total THEN RAISE EXCEPTION 'Child reconciliation failed'; END IF;
  IF (SELECT count(*) FROM public.pickup_instant_group_quote_links l JOIN public.pickup_transport_quotes t ON t.id=l.transport_quote_id AND t.instant_quote_id=l.instant_quote_id JOIN public.pickup_order_assignments a ON a.quote_id=t.id JOIN public.checkout_group_orders g ON g.group_id=l.group_id AND g.order_id=a.order_id WHERE l.group_id=v_group AND t.carrier_name IS NULL AND t.carrier_reference IS NULL AND a.transport_fee=t.transport_fee)<>2 THEN RAISE EXCEPTION 'Instant origin or carrier evidence mismatch'; END IF;
  IF EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group)
  OR EXISTS(SELECT 1 FROM public.checkout_group_orders g JOIN public.pickup_payment_requests r ON r.order_id=g.order_id WHERE g.group_id=v_group)
  OR EXISTS(SELECT 1 FROM public.checkout_group_orders g JOIN public.pickup_parcels p ON p.order_id=g.order_id WHERE g.group_id=v_group)
  THEN RAISE EXCEPTION 'Preparation created payment or parcel records'; END IF;
  IF EXISTS(SELECT 1 FROM public.products p WHERE p.id=ANY(v_products) AND p.stock IS DISTINCT FROM ((v_before->>p.id::text)::integer-1)) THEN RAISE EXCEPTION 'Stock reservation mismatch'; END IF;
  v_report:=v_report||jsonb_build_object('atomic_two_seller_creation','PASS','stock_deducted_once','PASS','no_payment_or_parcels','PASS','carrier_origin_without_fake_booking','PASS','paid_transport',CASE WHEN v_paid_transport>0 THEN 'PASS' ELSE 'SKIPPED: fixture has zero transportation charges' END);

  v_replay:=public.pickup_prepare_instant_group(v_key,v_address_id,v_shops,'Rollback test','0240000000',v_total);
  IF v_replay->>'group_id' IS DISTINCT FROM v_group::text OR v_replay->>'already_created' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Request replay failed'; END IF;
  IF EXISTS(SELECT 1 FROM public.products p WHERE p.id=ANY(v_products) AND p.stock IS DISTINCT FROM ((v_before->>p.id::text)::integer-1)) THEN RAISE EXCEPTION 'Replay changed inventory'; END IF;
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_prepare_instant_group(gen_random_uuid(),v_address_id,v_shops,'Rollback test','0240000000',v_total);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Quotation already ordered' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Quote reused under new key'; END IF;
  v_report:=v_report||jsonb_build_object('idempotent_retry','PASS','quote_reuse_blocked','PASS');
  RAISE SQLSTATE 'PZ401' USING MESSAGE='Rollback all test orders and flags';
 EXCEPTION WHEN SQLSTATE 'PZ401' THEN NULL;
 END;
 -- PL/pgSQL variables survive the deliberate rollback, records do not.
 IF v_group IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM public.checkout_groups WHERE id=v_group) OR EXISTS(SELECT 1 FROM public.pickup_instant_group_requests WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.pickup_instant_group_quote_links WHERE group_id=v_group) THEN RAISE EXCEPTION 'Test group survived rollback'; END IF;
  SELECT jsonb_object_agg(id::text,stock) INTO v_after FROM public.products WHERE id=ANY(v_products);
  IF v_before IS DISTINCT FROM v_after THEN RAISE EXCEPTION 'Stock not restored by rollback'; END IF;
  v_report:=v_report||jsonb_build_object('order_and_stock_rollback','PASS');
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled AND NOT order_bridge_enabled) THEN RAISE EXCEPTION 'Instant flags not restored'; END IF;
 v_report:=v_report||jsonb_build_object('production_flags_restored','PASS','real_payment_test','NOT RUN');
 PERFORM set_config('kivora.phase_f4_report',v_report::text,false);
END;
$test$;
COMMIT;
SELECT current_setting('kivora.phase_f4_report',true)::jsonb AS verification_result;
