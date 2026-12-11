-- ISOLATED STAGING ONLY. Synthetic payment evidence. Never execute on live database.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
SELECT set_config('kivora.f7_simulate','false',true);
SELECT set_config('kivora.f7_target','1',true);
DO $test$
DECLARE
 v_address record; v_candidate record; v_user uuid; v_address_id uuid;
 v_price jsonb; v_cart jsonb; v_shops jsonb:='[]'; v_sellers uuid[]:=ARRAY[]::uuid[];
 v_products uuid[]:=ARRAY[]::uuid[]; v_quote uuid; v_key uuid:=gen_random_uuid(); v_group uuid;
 v_total numeric:=0; v_review jsonb; v_result jsonb; v_replay jsonb;
 v_before jsonb; v_after jsonb; v_now timestamptz; v_report jsonb:='{}';
 v_count integer; v_sum numeric; v_paid_transport numeric;
 v_rejected boolean; v_target integer:=current_setting('kivora.f7_target')::integer;
 v_simulate boolean:=current_setting('kivora.f7_simulate')='true'; v_token uuid; v_reference text; v_provider_tx text; v_order uuid; v_original jsonb; v_other uuid; v_case text; v_key_before jsonb;
 v_station uuid; v_owner uuid; v_listing uuid; v_partner uuid; v_offer uuid; v_fee numeric; v_pair jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled AND NOT order_bridge_enabled AND NOT payment_connection_enabled AND preview_enabled AND confirmation_enabled AND grouped_review_enabled)
 THEN RAISE EXCEPTION 'Required disabled instant checkout gates not found'; END IF;
 IF has_function_privilege('anon','public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)','EXECUTE')
 OR has_function_privilege('authenticated','public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)','EXECUTE')
 OR has_function_privilege('service_role','public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)','EXECUTE')
 THEN RAISE EXCEPTION 'Unreleased order bridge is externally executable'; END IF;
 v_report:=jsonb_build_object('production_gates_closed','PASS','direct_execution_blocked','PASS');
 -- All fixture mutations and test orders are contained in this subtransaction.
 BEGIN
  -- Find an existing independent buyer address, approved station and two distinct
  -- approved non-food sellers with available products. Existing valid partnerships
  -- are reused; missing partnerships are created temporarily by their real RPCs.
  SELECT a.id,a.user_id,s.id,s.owner_user_id,c.pair
  INTO v_address_id,v_user,v_station,v_owner,v_pair
  FROM public.addresses a JOIN public.pickup_stations s
    ON lower(trim(s.region))=lower(trim(a.region))
  CROSS JOIN LATERAL (
   SELECT jsonb_agg(to_jsonb(x) ORDER BY x.seller_id) AS pair, count(*) AS n
   FROM (
    SELECT DISTINCT ON (pr.seller_id) pr.seller_id,pr.id AS product_id,
      (SELECT p.id FROM public.seller_pickup_partnerships p WHERE p.seller_id=pr.seller_id AND p.station_id=s.id AND p.status='active' ORDER BY p.id LIMIT 1) AS partnership_id
    FROM public.products pr JOIN public.seller_profiles sp ON sp.user_id=pr.seller_id AND sp.status='approved'
    JOIN public.storefront_product_prices vp ON vp.id=pr.id
    WHERE pr.approval_status='approved' AND pr.stock>=1 AND vp.price BETWEEN 0.01 AND 100000
      AND vp.price<=70 AND vp.price=round(vp.price,2) AND vp.price_status IN ('regular','promotion')
      AND pr.seller_id NOT IN (a.user_id,s.owner_user_id)
      AND public.is_approved_seller(pr.seller_id)
      AND NOT EXISTS(SELECT 1 FROM public.food_seller_settings fs WHERE fs.seller_id=pr.seller_id AND fs.is_food_seller)
      AND NOT EXISTS(SELECT 1 FROM public.pickup_station_members m WHERE m.station_id=s.id AND m.user_id=pr.seller_id AND m.status='active')
      AND NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments pa JOIN public.orders o ON o.id=pa.order_id WHERE pa.customer_id=a.user_id AND pa.seller_id=pr.seller_id AND o.status='pending_payment' AND o.payment_status='pending')
      AND NOT EXISTS(SELECT 1 FROM public.pickup_transport_quotes t WHERE t.customer_id=a.user_id AND t.station_id=s.id AND public.pickup_instant_cart_key(t.items)=jsonb_build_array(jsonb_build_object('product_id',pr.id,'qty',1)) AND ((t.status='requested' AND t.request_expires_at>now()) OR (t.status='quoted' AND t.quote_expires_at>now())))
      AND NOT EXISTS(SELECT 1 FROM public.seller_pickup_partnerships p WHERE p.station_id=s.id AND p.seller_id=pr.seller_id AND p.status IN ('requested','suspended'))
      AND (
       NOT EXISTS(SELECT 1 FROM public.seller_pickup_partnerships p WHERE p.station_id=s.id AND p.seller_id=pr.seller_id AND p.status='active')
       OR EXISTS(SELECT 1 FROM public.seller_pickup_partnerships p JOIN public.pickup_partnership_offers o ON o.partnership_id=p.id JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id AND d.decision='accepted'
        WHERE p.station_id=s.id AND p.seller_id=pr.seller_id AND p.status='active'
        AND o.id=(SELECT o2.id FROM public.pickup_partnership_offers o2 JOIN public.pickup_partnership_offer_decisions d2 ON d2.offer_id=o2.id AND d2.decision='accepted' WHERE o2.partnership_id=p.id ORDER BY o2.version_number DESC LIMIT 1)
        AND o.suspension_count=(SELECT count(*) FROM public.pickup_station_admin_log WHERE station_id=s.id AND action='suspend'))
      )
    ORDER BY pr.seller_id,pr.id LIMIT v_target
   ) x
  ) c
  WHERE s.status='approved' AND 'parcel_collection'=ANY(s.collection_services)
    AND a.user_id<>s.owner_user_id
    AND EXISTS(SELECT 1 FROM public.pickup_station_members m WHERE m.station_id=s.id AND m.user_id=s.owner_user_id AND m.status='active' AND m.role='owner')
    AND NOT EXISTS(SELECT 1 FROM public.pickup_station_members m WHERE m.station_id=s.id AND m.user_id=a.user_id AND m.status='active')
    AND c.n=v_target
  ORDER BY s.id,a.id LIMIT 1;
  IF v_address_id IS NULL THEN
   v_report:=v_report||jsonb_build_object('atomic_order_tests','SKIPPED: no independent address, approved station and one suitable approved non-food seller with stock found');
   RAISE SQLSTATE 'PZ401' USING MESSAGE='Rollback all test fixtures';
  END IF;
  SELECT least(3,marketplace_max_fee) INTO v_fee FROM public.pickup_settings WHERE id=true;
  IF v_fee IS NULL OR v_fee<0 THEN RAISE EXCEPTION 'Marketplace fee settings unavailable'; END IF;
  FOR v_candidate IN SELECT (value->>'seller_id')::uuid AS seller_id,(value->>'product_id')::uuid AS product_id,(value->>'partnership_id')::uuid AS partnership_id FROM jsonb_array_elements(v_pair)
  LOOP
   v_partner:=v_candidate.partnership_id;
   IF v_partner IS NULL THEN
    IF v_listing IS NULL THEN
     PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
     PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);
     v_listing:=public.pickup_publish_listing(v_station,'0200000000',v_fee,v_fee,v_fee,NULL,NULL,'Rollback-only instant test',false);
    END IF;
    PERFORM set_config('request.jwt.claim.sub',v_candidate.seller_id::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_candidate.seller_id,'role','authenticated')::text,true);
    v_partner:=public.pickup_request_priced_partnership(v_station,v_listing,'Rollback-only instant test');
    SELECT id INTO STRICT v_offer FROM public.pickup_partnership_offers WHERE partnership_id=v_partner AND version_number=1;
    PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);
    IF public.pickup_respond_to_offer(v_offer,'accepted') IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Temporary partnership acceptance failed'; END IF;
   END IF;
   PERFORM set_config('request.jwt.claim.sub',v_candidate.seller_id::text,true);
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_candidate.seller_id,'role','authenticated')::text,true);
   IF public.pickup_save_instant_rates(v_partner,10,15,20,true) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Temporary transport rates failed'; END IF;
   IF public.pickup_save_instant_product_size(v_candidate.product_id,'small') IS DISTINCT FROM true THEN RAISE EXCEPTION 'Temporary parcel classification failed'; END IF;
   PERFORM set_config('request.jwt.claim.sub',v_user::text,true);
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_user,'role','authenticated')::text,true);
   v_cart:=jsonb_build_array(jsonb_build_object('product_id',v_candidate.product_id,'qty',1));
   v_price:=public.pickup_preview_instant_price_v2(v_station,v_address_id,v_cart);
   IF v_price->>'available' IS DISTINCT FROM 'true' OR (v_price->>'transport_fee')::numeric IS DISTINCT FROM 10::numeric THEN RAISE EXCEPTION 'Temporary fixture price unavailable: %',coalesce(v_price->>'reason','unknown'); END IF;
   v_now:=clock_timestamp();
   INSERT INTO public.pickup_instant_quotes(customer_id,seller_id,station_id,address_id,product_id,cart_items,price_snapshot,created_at,expires_at)
   VALUES(v_user,v_candidate.seller_id,v_station,v_address_id,v_candidate.product_id,v_cart,v_price-'available',v_now,v_now+interval '15 minutes') RETURNING id INTO v_quote;
   v_shops:=v_shops||jsonb_build_array(jsonb_build_object('seller_id',v_candidate.seller_id,'quote_id',v_quote,'items',v_cart));
   v_sellers:=array_append(v_sellers,v_candidate.seller_id);
   v_products:=array_append(v_products,v_candidate.product_id);
   v_total:=v_total+(v_price->>'total')::numeric;
  END LOOP;
  IF cardinality(v_sellers)<>v_target THEN RAISE EXCEPTION 'Single-seller fixture creation incomplete'; END IF;
  v_report:=v_report||jsonb_build_object('temporary_fixture_created','PASS');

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

  IF v_total>1000 THEN RAISE EXCEPTION 'Pilot fixture total exceeds test cap; choose an inexpensive eligible fixture'; END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_instant_pilot_customers WHERE customer_id=v_user) THEN RAISE EXCEPTION 'Use a staging fixture without a preexisting allowlist entry'; END IF;
  -- Temporarily open only within this private uncommitted subtransaction.
  UPDATE public.pickup_instant_policy SET enabled=true,order_bridge_enabled=true,payment_connection_enabled=true WHERE id=true;
  UPDATE public.checkout_group_settings SET grouped_checkout_enabled=true,grouped_prepaid_enabled=true,maximum_sellers=greatest(maximum_sellers,2) WHERE id=true;
  UPDATE public.pickup_settings SET quote_requests_enabled=true,partner_checkout_enabled=true,partner_payment_enabled=true,parcel_operations_enabled=true,collection_verification_enabled=true,verification_method='otp' WHERE id=true;

  IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND pilot_only) THEN RAISE EXCEPTION 'Pilot mode required'; END IF;
  IF public.pickup_instant_payment_ui(NULL)->>'enabled' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Unauthorized pilot UI enabled'; END IF;
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_server_prepare_instant_group(v_user,v_key,v_address_id,v_shops,'Rollback test','0240000000',v_total);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Instant payment pilot unavailable for this account or amount' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Unlisted customer reached checkout'; END IF;
  INSERT INTO public.pickup_instant_pilot_customers(customer_id,maximum_total,expires_at) VALUES(v_user,v_total-0.01,clock_timestamp()+interval '30 minutes');
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_server_prepare_instant_group(v_user,v_key,v_address_id,v_shops,'Rollback test','0240000000',v_total);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Instant payment pilot unavailable for this account or amount' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Over-limit checkout accepted'; END IF;
  UPDATE public.pickup_instant_pilot_customers SET maximum_total=v_total,expires_at=clock_timestamp()-interval '1 minute' WHERE customer_id=v_user;
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_server_prepare_instant_group(v_user,v_key,v_address_id,v_shops,'Rollback test','0240000000',v_total);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Instant payment pilot unavailable for this account or amount' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Expired pilot customer accepted'; END IF;
  UPDATE public.pickup_instant_pilot_customers SET expires_at=clock_timestamp()+interval '30 minutes' WHERE customer_id=v_user;
  IF public.pickup_instant_payment_ui(NULL)->>'enabled' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Eligible pilot UI unavailable'; END IF;
  v_report:=v_report||jsonb_build_object('unlisted_customer_blocked','PASS','pilot_limit_enforced','PASS','expired_access_blocked','PASS','eligible_account_ui','PASS');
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
  IF v_count<>v_target OR v_sum IS DISTINCT FROM v_total THEN RAISE EXCEPTION 'Child reconciliation failed'; END IF;
  IF (SELECT count(*) FROM public.pickup_instant_group_quote_links l JOIN public.pickup_transport_quotes t ON t.id=l.transport_quote_id AND t.instant_quote_id=l.instant_quote_id JOIN public.pickup_order_assignments a ON a.quote_id=t.id JOIN public.checkout_group_orders g ON g.group_id=l.group_id AND g.order_id=a.order_id WHERE l.group_id=v_group AND t.carrier_name IS NULL AND t.carrier_reference IS NULL AND a.transport_fee=t.transport_fee)<>v_target THEN RAISE EXCEPTION 'Instant origin or carrier evidence mismatch'; END IF;
  IF EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group)
  OR EXISTS(SELECT 1 FROM public.checkout_group_orders g JOIN public.pickup_payment_requests r ON r.order_id=g.order_id WHERE g.group_id=v_group)
  OR EXISTS(SELECT 1 FROM public.checkout_group_orders g JOIN public.pickup_parcels p ON p.order_id=g.order_id WHERE g.group_id=v_group)
  THEN RAISE EXCEPTION 'Preparation created payment or parcel records'; END IF;
  IF EXISTS(SELECT 1 FROM public.products p WHERE p.id=ANY(v_products) AND p.stock IS DISTINCT FROM ((v_before->>p.id::text)::integer-1)) THEN RAISE EXCEPTION 'Stock reservation mismatch'; END IF;
  v_report:=v_report||jsonb_build_object('atomic_order_creation','PASS','stock_deducted_once','PASS','no_payment_or_parcels','PASS','carrier_origin_without_fake_booking','PASS','paid_transport',CASE WHEN v_paid_transport>0 THEN 'PASS' ELSE 'SKIPPED: fixture has zero transportation charges' END);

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
  -- Verify the trusted wrapper recovers the same request without new orders.
  v_replay:=public.pickup_server_prepare_instant_group(v_user,v_key,v_address_id,v_shops,'Rollback test','0240000000',v_total);
  IF v_replay->>'group_id' IS DISTINCT FROM v_group::text OR v_replay->>'already_created' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Trusted server retry mismatch'; END IF;
  -- An unrelated new request key must be rejected before new commercial records.
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_server_prepare_instant_group(v_user,gen_random_uuid(),v_address_id,v_shops,'Rollback test','0240000000',v_total);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Recover the previous instant checkout first' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Overlapping checkout accepted'; END IF;
  v_report:=v_report||jsonb_build_object('trusted_server_retry','PASS','overlapping_checkout_blocked','PASS');
  -- Test cancellation in a nested rollback, then resume the original payment lifecycle.
  BEGIN
   SELECT order_id INTO STRICT v_order FROM public.checkout_group_orders WHERE group_id=v_group ORDER BY order_id LIMIT 1;
   v_rejected:=false;
   BEGIN
    UPDATE public.orders SET status='cancelled',cancelled_at=clock_timestamp(),cancelled_by='buyer' WHERE id=v_order;
   EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Cancel unpaid instant orders through their master checkout' THEN RAISE; END IF;
    v_rejected:=true;
   END;
   IF NOT v_rejected THEN RAISE EXCEPTION 'Individual child cancellation allowed'; END IF;
   PERFORM set_config('request.jwt.claim.sub',v_sellers[1]::text,true);
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_sellers[1],'role','authenticated')::text,true);
   v_rejected:=false;
   BEGIN
    PERFORM public.pickup_cancel_unpaid_instant_group(v_group);
   EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Checkout unavailable' THEN RAISE; END IF;
    v_rejected:=true;
   END;
   IF NOT v_rejected THEN RAISE EXCEPTION 'Cross-account cancellation allowed'; END IF;
   PERFORM set_config('request.jwt.claim.sub',v_user::text,true);
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_user,'role','authenticated')::text,true);
   v_result:=public.pickup_cancel_unpaid_instant_group(v_group);
   IF v_result->>'status' IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Master cancellation failed'; END IF;
   IF (SELECT count(*) FROM public.checkout_group_orders c JOIN public.orders o ON o.id=c.order_id WHERE c.group_id=v_group AND o.status='cancelled')<>v_target THEN RAISE EXCEPTION 'Partial cancellation'; END IF;
   SELECT jsonb_object_agg(id::text,stock) INTO v_after FROM public.products WHERE id=ANY(v_products);
   IF v_before IS DISTINCT FROM v_after THEN RAISE EXCEPTION 'Cancelled inventory not restored'; END IF;
   IF public.pickup_cancel_unpaid_instant_group(v_group)->>'status' IS DISTINCT FROM 'already_cancelled' THEN RAISE EXCEPTION 'Cancellation retry failed'; END IF;
   SELECT jsonb_object_agg(id::text,stock) INTO v_after FROM public.products WHERE id=ANY(v_products);
   IF v_before IS DISTINCT FROM v_after THEN RAISE EXCEPTION 'Cancellation restored stock twice'; END IF;
   IF public.pickup_instant_payment_ui(v_group)->>'payment_status' IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Cancelled UI projection mismatch'; END IF;
   v_report:=v_report||jsonb_build_object('child_cancel_blocked','PASS','cross_account_cancel_blocked','PASS','atomic_unpaid_cancel','PASS','cancel_stock_restored_once','PASS','cancelled_ui_projection','PASS');
   RAISE SQLSTATE 'PZ408' USING MESSAGE='Rollback cancellation test';
  EXCEPTION WHEN SQLSTATE 'PZ408' THEN NULL;
  END;
  -- The database reservation trigger, not just the server precheck, enforces the pilot.
  UPDATE public.pickup_instant_pilot_customers SET expires_at=clock_timestamp()-interval '1 minute' WHERE customer_id=v_user;
  v_rejected:=false;
  BEGIN
   PERFORM public.begin_checkout_group_provider_payment(v_user,v_group,'MTN','0240000000');
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Instant payment pilot unavailable for this account or amount' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected OR EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group) THEN RAISE EXCEPTION 'Expired pilot payment reserved'; END IF;
  UPDATE public.pickup_instant_pilot_customers SET expires_at=clock_timestamp()+interval '30 minutes' WHERE customer_id=v_user;
  v_report:=v_report||jsonb_build_object('database_payment_gate_enforced','PASS');
  -- This claims a reservation in the database only. Do NOT use its reference
  -- or attempt token for any external request.
  v_result:=public.begin_checkout_group_provider_payment(v_user,v_group,'MTN','0240000000');
  IF v_result->>'should_submit' IS DISTINCT FROM 'true' OR v_result->>'stage' IS DISTINCT FROM 'initial_in_flight' OR (v_result->>'amount')::numeric IS DISTINCT FROM v_total THEN RAISE EXCEPTION 'Single seller master reservation mismatch'; END IF;
  IF (SELECT count(*) FROM public.checkout_group_payment_allocations WHERE group_id=v_group)<>v_target OR (SELECT sum(allocated_amount) FROM public.checkout_group_payment_allocations WHERE group_id=v_group) IS DISTINCT FROM v_total THEN RAISE EXCEPTION 'Single seller allocation mismatch'; END IF;
  v_reference:=v_result->>'reference';v_token:=(v_result->>'attempt_token')::uuid;
  IF v_reference IS NULL OR length(v_reference)<>40 OR v_reference !~ '^KVG-PAY-[a-f0-9]{32}$' OR v_token IS NULL THEN RAISE EXCEPTION 'Invalid reservation identifiers'; END IF;
  v_replay:=public.begin_checkout_group_provider_payment(v_user,v_group,'MTN','0240000000');
  IF v_replay->>'should_submit' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Duplicate provider submission allowed'; END IF;
  IF EXISTS(SELECT 1 FROM public.checkout_group_payment_receipts WHERE group_id=v_group) THEN RAISE EXCEPTION 'Unexpected verified receipt'; END IF;
  v_report:=v_report||jsonb_build_object('master_reservation','PASS','payment_allocation','PASS','provider_resubmission_blocked','PASS','no_verified_payment_receipt','PASS');
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_cancel_unpaid_instant_group(v_group);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Payment reserved; reconciliation required' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Cancellation accepted after payment reservation'; END IF;
  v_report:=v_report||jsonb_build_object('reserved_payment_cancel_blocked','PASS');
  -- Owner-scoped recovery must match the reserved group.
  v_original:=public.pickup_recover_instant_group(v_key);
  IF v_original->>'found' IS DISTINCT FROM 'true' OR v_original->>'group_id' IS DISTINCT FROM v_group::text THEN RAISE EXCEPTION 'Request recovery mismatch'; END IF;
  v_original:=public.pickup_instant_payment_ui(v_group);
  IF v_original->>'found' IS DISTINCT FROM 'true' OR v_original->>'reserved' IS DISTINCT FROM 'true' OR v_original->>'start_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Reserved payment UI mismatch'; END IF;
  v_other:=v_sellers[1];
  PERFORM set_config('request.jwt.claim.sub',v_other::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_other,'role','authenticated')::text,true);
  IF public.pickup_recover_instant_group(v_key)->>'found' IS DISTINCT FROM 'false' OR public.pickup_instant_payment_ui(v_group)->>'found' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Cross-account checkout disclosure'; END IF;
  SELECT order_id INTO STRICT v_order FROM public.checkout_group_orders WHERE group_id=v_group AND seller_id=v_other;
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_record_instant_carrier(v_order,'Rollback test carrier','ROLLBACK-ONLY');
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Verified paid instant order required' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Unpaid carrier evidence allowed'; END IF;
  PERFORM set_config('request.jwt.claim.sub',v_user::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_user,'role','authenticated')::text,true);
  v_report:=v_report||jsonb_build_object('owner_recovery','PASS','cross_account_blocked','PASS','unpaid_carrier_blocked','PASS');

  -- Simulated provider stage transitions only. No external request, no actual OTP.
  v_result:=public.complete_checkout_group_provider_attempt(v_group,v_token,'otp_required');
  IF v_result->>'stage' IS DISTINCT FROM 'otp_required' THEN RAISE EXCEPTION 'OTP stage transition failed'; END IF;
  IF public.pickup_instant_payment_ui(v_group)->>'otp_allowed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'OTP availability projection mismatch'; END IF;
  UPDATE public.pickup_instant_pilot_customers SET expires_at=clock_timestamp()-interval '1 minute' WHERE customer_id=v_user;
  v_rejected:=false;
  BEGIN
   PERFORM public.claim_checkout_group_otp_attempt(v_user,v_group);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Instant payment pilot unavailable for this account or amount' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Expired pilot OTP accepted'; END IF;
  UPDATE public.pickup_instant_pilot_customers SET expires_at=clock_timestamp()+interval '30 minutes' WHERE customer_id=v_user;
  v_report:=v_report||jsonb_build_object('database_otp_gate_enforced','PASS');
  v_result:=public.claim_checkout_group_otp_attempt(v_user,v_group);
  IF v_result->>'should_submit' IS DISTINCT FROM 'true' OR v_result->>'stage' IS DISTINCT FROM 'otp_in_flight' THEN RAISE EXCEPTION 'OTP claim failed'; END IF;
  v_token:=(v_result->>'attempt_token')::uuid;
  v_rejected:=false;
  BEGIN
   PERFORM public.claim_checkout_group_otp_attempt(v_user,v_group);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'OTP submission is unavailable' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Duplicate OTP claim accepted'; END IF;
  v_result:=public.complete_checkout_group_provider_attempt(v_group,v_token,'prompt');
  IF v_result->>'stage' IS DISTINCT FROM 'prompt' OR public.pickup_instant_payment_ui(v_group)->>'otp_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Prompt stage transition failed'; END IF;
  v_report:=v_report||jsonb_build_object('otp_claim','PASS','duplicate_otp_blocked','PASS','prompt_transition','PASS');

  -- The next evidence values are synthetic and are valid ONLY in isolated staging.
  IF public.pickup_close_verified_failed_payment(v_reference,v_total,'STAGING-FAILURE')->>'status' IS DISTINCT FROM 'cancellation_required' THEN RAISE EXCEPTION 'Closure permitted without cancellation request'; END IF;
  IF public.pickup_close_verified_failed_payment(v_reference,v_total+0.01,'STAGING-FAILURE')->>'status' IS DISTINCT FROM 'review' THEN RAISE EXCEPTION 'Wrong amount accepted'; END IF;
  PERFORM set_config('request.jwt.claim.sub',v_other::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_other,'role','authenticated')::text,true);
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_request_instant_cancel(v_group);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Checkout unavailable' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Cross-account cancellation request accepted'; END IF;
  PERFORM set_config('request.jwt.claim.sub',v_user::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_user,'role','authenticated')::text,true);
  IF public.pickup_request_instant_cancel(v_group)->>'requested' IS DISTINCT FROM 'true' OR public.pickup_instant_cancel_request_status(v_group)->>'requested' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Cancellation request not recorded'; END IF;
  IF public.pickup_close_verified_failed_payment(v_reference,v_total,'STAGING-FAILURE')->>'status' IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Verified failure closure failed'; END IF;
  SELECT jsonb_object_agg(id::text,stock) INTO v_after FROM public.products WHERE id=ANY(v_products);
  IF v_after IS DISTINCT FROM v_before THEN RAISE EXCEPTION 'Closure did not restore inventory'; END IF;
  IF public.pickup_instant_payment_ui(v_group)->>'payment_status' IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Cancelled payment UI mismatch'; END IF;
  IF public.pickup_close_verified_failed_payment(v_reference,v_total,'STAGING-FAILURE')->>'status' IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Closure retry failed'; END IF;
  SELECT jsonb_object_agg(id::text,stock) INTO v_after FROM public.products WHERE id=ANY(v_products);
  IF v_after IS DISTINCT FROM v_before THEN RAISE EXCEPTION 'Closure retry restored inventory twice'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group AND reference=v_reference)
  OR NOT EXISTS(SELECT 1 FROM public.checkout_group_provider_sessions WHERE group_id=v_group)
  OR NOT EXISTS(SELECT 1 FROM public.pickup_instant_payment_closures WHERE group_id=v_group AND reference=v_reference)
  OR (SELECT count(*) FROM public.checkout_group_payment_allocations WHERE group_id=v_group)<>v_target THEN RAISE EXCEPTION 'Original payment history lost'; END IF;
  v_report:=v_report||jsonb_build_object('closure_requires_request','PASS','closure_exact_amount','PASS','cross_account_request_blocked','PASS','verified_failure_cancelled','PASS','closure_stock_restored_once','PASS','closure_ui_cancelled','PASS','payment_history_preserved','PASS');
  -- Explicitly simulate a late receipt in staging; never do this on production.
  v_result:=public.record_verified_checkout_group_payment(v_reference,'STAGING-LATE-'||gen_random_uuid()::text,v_total,'GHS');
  IF v_result->>'status' IS DISTINCT FROM 'review' OR v_result->>'receipt_recorded' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Late receipt not retained for review: %',v_result; END IF;
  IF public.finalize_verified_checkout_group(v_group)->>'status' IS DISTINCT FROM 'review' THEN RAISE EXCEPTION 'Late payment incorrectly finalized'; END IF;
  IF public.pickup_instant_payment_ui(v_group)->>'payment_status' IS DISTINCT FROM 'review' THEN RAISE EXCEPTION 'Late receipt not visible for review'; END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_parcels p JOIN public.checkout_group_orders c ON c.order_id=p.order_id WHERE c.group_id=v_group) THEN RAISE EXCEPTION 'Cancelled order created a parcel'; END IF;
  v_report:=v_report||jsonb_build_object('late_receipt_retained','PASS','late_payment_fulfillment_blocked','PASS');
  RAISE SQLSTATE 'PZ401' USING MESSAGE='Rollback all test orders and flags';
 EXCEPTION WHEN SQLSTATE 'PZ401' THEN NULL;
 END;
 -- PL/pgSQL variables survive the deliberate rollback, records do not.
 IF v_group IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM public.checkout_groups WHERE id=v_group) OR EXISTS(SELECT 1 FROM public.pickup_instant_group_requests WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.pickup_instant_group_quote_links WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.checkout_group_provider_sessions WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.checkout_group_payment_allocations WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.checkout_group_payment_receipts WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.pickup_instant_payment_closures WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.pickup_instant_cancel_requests WHERE group_id=v_group) THEN RAISE EXCEPTION 'Test group survived rollback'; END IF;
  SELECT jsonb_object_agg(id::text,stock) INTO v_after FROM public.products WHERE id=ANY(v_products);
  IF v_before IS DISTINCT FROM v_after THEN RAISE EXCEPTION 'Stock not restored by rollback'; END IF;
  v_report:=v_report||jsonb_build_object('order_and_stock_rollback','PASS');
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled AND NOT order_bridge_enabled AND NOT payment_connection_enabled) THEN RAISE EXCEPTION 'Instant flags not restored'; END IF;
 v_report:=v_report||jsonb_build_object('production_flags_restored','PASS','real_payment_test','NOT RUN');
 PERFORM set_config('kivora.closure_report_'||v_target::text,v_report::text,true);
END;
$test$;
SELECT set_config('kivora.f7_target','2',true);
DO $test$
DECLARE
 v_address record; v_candidate record; v_user uuid; v_address_id uuid;
 v_price jsonb; v_cart jsonb; v_shops jsonb:='[]'; v_sellers uuid[]:=ARRAY[]::uuid[];
 v_products uuid[]:=ARRAY[]::uuid[]; v_quote uuid; v_key uuid:=gen_random_uuid(); v_group uuid;
 v_total numeric:=0; v_review jsonb; v_result jsonb; v_replay jsonb;
 v_before jsonb; v_after jsonb; v_now timestamptz; v_report jsonb:='{}';
 v_count integer; v_sum numeric; v_paid_transport numeric;
 v_rejected boolean; v_target integer:=current_setting('kivora.f7_target')::integer;
 v_simulate boolean:=current_setting('kivora.f7_simulate')='true'; v_token uuid; v_reference text; v_provider_tx text; v_order uuid; v_original jsonb; v_other uuid; v_case text; v_key_before jsonb;
 v_station uuid; v_owner uuid; v_listing uuid; v_partner uuid; v_offer uuid; v_fee numeric; v_pair jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled AND NOT order_bridge_enabled AND NOT payment_connection_enabled AND preview_enabled AND confirmation_enabled AND grouped_review_enabled)
 THEN RAISE EXCEPTION 'Required disabled instant checkout gates not found'; END IF;
 IF has_function_privilege('anon','public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)','EXECUTE')
 OR has_function_privilege('authenticated','public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)','EXECUTE')
 OR has_function_privilege('service_role','public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)','EXECUTE')
 THEN RAISE EXCEPTION 'Unreleased order bridge is externally executable'; END IF;
 v_report:=jsonb_build_object('production_gates_closed','PASS','direct_execution_blocked','PASS');
 -- All fixture mutations and test orders are contained in this subtransaction.
 BEGIN
  -- Find an existing independent buyer address, approved station and two distinct
  -- approved non-food sellers with available products. Existing valid partnerships
  -- are reused; missing partnerships are created temporarily by their real RPCs.
  SELECT a.id,a.user_id,s.id,s.owner_user_id,c.pair
  INTO v_address_id,v_user,v_station,v_owner,v_pair
  FROM public.addresses a JOIN public.pickup_stations s
    ON lower(trim(s.region))=lower(trim(a.region))
  CROSS JOIN LATERAL (
   SELECT jsonb_agg(to_jsonb(x) ORDER BY x.seller_id) AS pair, count(*) AS n
   FROM (
    SELECT DISTINCT ON (pr.seller_id) pr.seller_id,pr.id AS product_id,
      (SELECT p.id FROM public.seller_pickup_partnerships p WHERE p.seller_id=pr.seller_id AND p.station_id=s.id AND p.status='active' ORDER BY p.id LIMIT 1) AS partnership_id
    FROM public.products pr JOIN public.seller_profiles sp ON sp.user_id=pr.seller_id AND sp.status='approved'
    JOIN public.storefront_product_prices vp ON vp.id=pr.id
    WHERE pr.approval_status='approved' AND pr.stock>=1 AND vp.price BETWEEN 0.01 AND 100000
      AND vp.price<=70 AND vp.price=round(vp.price,2) AND vp.price_status IN ('regular','promotion')
      AND pr.seller_id NOT IN (a.user_id,s.owner_user_id)
      AND public.is_approved_seller(pr.seller_id)
      AND NOT EXISTS(SELECT 1 FROM public.food_seller_settings fs WHERE fs.seller_id=pr.seller_id AND fs.is_food_seller)
      AND NOT EXISTS(SELECT 1 FROM public.pickup_station_members m WHERE m.station_id=s.id AND m.user_id=pr.seller_id AND m.status='active')
      AND NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments pa JOIN public.orders o ON o.id=pa.order_id WHERE pa.customer_id=a.user_id AND pa.seller_id=pr.seller_id AND o.status='pending_payment' AND o.payment_status='pending')
      AND NOT EXISTS(SELECT 1 FROM public.pickup_transport_quotes t WHERE t.customer_id=a.user_id AND t.station_id=s.id AND public.pickup_instant_cart_key(t.items)=jsonb_build_array(jsonb_build_object('product_id',pr.id,'qty',1)) AND ((t.status='requested' AND t.request_expires_at>now()) OR (t.status='quoted' AND t.quote_expires_at>now())))
      AND NOT EXISTS(SELECT 1 FROM public.seller_pickup_partnerships p WHERE p.station_id=s.id AND p.seller_id=pr.seller_id AND p.status IN ('requested','suspended'))
      AND (
       NOT EXISTS(SELECT 1 FROM public.seller_pickup_partnerships p WHERE p.station_id=s.id AND p.seller_id=pr.seller_id AND p.status='active')
       OR EXISTS(SELECT 1 FROM public.seller_pickup_partnerships p JOIN public.pickup_partnership_offers o ON o.partnership_id=p.id JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id AND d.decision='accepted'
        WHERE p.station_id=s.id AND p.seller_id=pr.seller_id AND p.status='active'
        AND o.id=(SELECT o2.id FROM public.pickup_partnership_offers o2 JOIN public.pickup_partnership_offer_decisions d2 ON d2.offer_id=o2.id AND d2.decision='accepted' WHERE o2.partnership_id=p.id ORDER BY o2.version_number DESC LIMIT 1)
        AND o.suspension_count=(SELECT count(*) FROM public.pickup_station_admin_log WHERE station_id=s.id AND action='suspend'))
      )
    ORDER BY pr.seller_id,pr.id LIMIT v_target
   ) x
  ) c
  WHERE s.status='approved' AND 'parcel_collection'=ANY(s.collection_services)
    AND a.user_id<>s.owner_user_id
    AND EXISTS(SELECT 1 FROM public.pickup_station_members m WHERE m.station_id=s.id AND m.user_id=s.owner_user_id AND m.status='active' AND m.role='owner')
    AND NOT EXISTS(SELECT 1 FROM public.pickup_station_members m WHERE m.station_id=s.id AND m.user_id=a.user_id AND m.status='active')
    AND c.n=v_target
  ORDER BY s.id,a.id LIMIT 1;
  IF v_address_id IS NULL THEN
   v_report:=v_report||jsonb_build_object('atomic_order_tests','SKIPPED: no independent address, approved station and one suitable approved non-food seller with stock found');
   RAISE SQLSTATE 'PZ401' USING MESSAGE='Rollback all test fixtures';
  END IF;
  SELECT least(3,marketplace_max_fee) INTO v_fee FROM public.pickup_settings WHERE id=true;
  IF v_fee IS NULL OR v_fee<0 THEN RAISE EXCEPTION 'Marketplace fee settings unavailable'; END IF;
  FOR v_candidate IN SELECT (value->>'seller_id')::uuid AS seller_id,(value->>'product_id')::uuid AS product_id,(value->>'partnership_id')::uuid AS partnership_id FROM jsonb_array_elements(v_pair)
  LOOP
   v_partner:=v_candidate.partnership_id;
   IF v_partner IS NULL THEN
    IF v_listing IS NULL THEN
     PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
     PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);
     v_listing:=public.pickup_publish_listing(v_station,'0200000000',v_fee,v_fee,v_fee,NULL,NULL,'Rollback-only instant test',false);
    END IF;
    PERFORM set_config('request.jwt.claim.sub',v_candidate.seller_id::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_candidate.seller_id,'role','authenticated')::text,true);
    v_partner:=public.pickup_request_priced_partnership(v_station,v_listing,'Rollback-only instant test');
    SELECT id INTO STRICT v_offer FROM public.pickup_partnership_offers WHERE partnership_id=v_partner AND version_number=1;
    PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);
    IF public.pickup_respond_to_offer(v_offer,'accepted') IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Temporary partnership acceptance failed'; END IF;
   END IF;
   PERFORM set_config('request.jwt.claim.sub',v_candidate.seller_id::text,true);
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_candidate.seller_id,'role','authenticated')::text,true);
   IF public.pickup_save_instant_rates(v_partner,10,15,20,true) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Temporary transport rates failed'; END IF;
   IF public.pickup_save_instant_product_size(v_candidate.product_id,'small') IS DISTINCT FROM true THEN RAISE EXCEPTION 'Temporary parcel classification failed'; END IF;
   PERFORM set_config('request.jwt.claim.sub',v_user::text,true);
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_user,'role','authenticated')::text,true);
   v_cart:=jsonb_build_array(jsonb_build_object('product_id',v_candidate.product_id,'qty',1));
   v_price:=public.pickup_preview_instant_price_v2(v_station,v_address_id,v_cart);
   IF v_price->>'available' IS DISTINCT FROM 'true' OR (v_price->>'transport_fee')::numeric IS DISTINCT FROM 10::numeric THEN RAISE EXCEPTION 'Temporary fixture price unavailable: %',coalesce(v_price->>'reason','unknown'); END IF;
   v_now:=clock_timestamp();
   INSERT INTO public.pickup_instant_quotes(customer_id,seller_id,station_id,address_id,product_id,cart_items,price_snapshot,created_at,expires_at)
   VALUES(v_user,v_candidate.seller_id,v_station,v_address_id,v_candidate.product_id,v_cart,v_price-'available',v_now,v_now+interval '15 minutes') RETURNING id INTO v_quote;
   v_shops:=v_shops||jsonb_build_array(jsonb_build_object('seller_id',v_candidate.seller_id,'quote_id',v_quote,'items',v_cart));
   v_sellers:=array_append(v_sellers,v_candidate.seller_id);
   v_products:=array_append(v_products,v_candidate.product_id);
   v_total:=v_total+(v_price->>'total')::numeric;
  END LOOP;
  IF cardinality(v_sellers)<>v_target THEN RAISE EXCEPTION 'Single-seller fixture creation incomplete'; END IF;
  v_report:=v_report||jsonb_build_object('temporary_fixture_created','PASS');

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

  IF v_total>1000 THEN RAISE EXCEPTION 'Pilot fixture total exceeds test cap; choose an inexpensive eligible fixture'; END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_instant_pilot_customers WHERE customer_id=v_user) THEN RAISE EXCEPTION 'Use a staging fixture without a preexisting allowlist entry'; END IF;
  -- Temporarily open only within this private uncommitted subtransaction.
  UPDATE public.pickup_instant_policy SET enabled=true,order_bridge_enabled=true,payment_connection_enabled=true WHERE id=true;
  UPDATE public.checkout_group_settings SET grouped_checkout_enabled=true,grouped_prepaid_enabled=true,maximum_sellers=greatest(maximum_sellers,2) WHERE id=true;
  UPDATE public.pickup_settings SET quote_requests_enabled=true,partner_checkout_enabled=true,partner_payment_enabled=true,parcel_operations_enabled=true,collection_verification_enabled=true,verification_method='otp' WHERE id=true;

  IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND pilot_only) THEN RAISE EXCEPTION 'Pilot mode required'; END IF;
  IF public.pickup_instant_payment_ui(NULL)->>'enabled' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Unauthorized pilot UI enabled'; END IF;
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_server_prepare_instant_group(v_user,v_key,v_address_id,v_shops,'Rollback test','0240000000',v_total);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Instant payment pilot unavailable for this account or amount' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Unlisted customer reached checkout'; END IF;
  INSERT INTO public.pickup_instant_pilot_customers(customer_id,maximum_total,expires_at) VALUES(v_user,v_total-0.01,clock_timestamp()+interval '30 minutes');
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_server_prepare_instant_group(v_user,v_key,v_address_id,v_shops,'Rollback test','0240000000',v_total);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Instant payment pilot unavailable for this account or amount' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Over-limit checkout accepted'; END IF;
  UPDATE public.pickup_instant_pilot_customers SET maximum_total=v_total,expires_at=clock_timestamp()-interval '1 minute' WHERE customer_id=v_user;
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_server_prepare_instant_group(v_user,v_key,v_address_id,v_shops,'Rollback test','0240000000',v_total);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Instant payment pilot unavailable for this account or amount' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Expired pilot customer accepted'; END IF;
  UPDATE public.pickup_instant_pilot_customers SET expires_at=clock_timestamp()+interval '30 minutes' WHERE customer_id=v_user;
  IF public.pickup_instant_payment_ui(NULL)->>'enabled' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Eligible pilot UI unavailable'; END IF;
  v_report:=v_report||jsonb_build_object('unlisted_customer_blocked','PASS','pilot_limit_enforced','PASS','expired_access_blocked','PASS','eligible_account_ui','PASS');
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
  IF v_count<>v_target OR v_sum IS DISTINCT FROM v_total THEN RAISE EXCEPTION 'Child reconciliation failed'; END IF;
  IF (SELECT count(*) FROM public.pickup_instant_group_quote_links l JOIN public.pickup_transport_quotes t ON t.id=l.transport_quote_id AND t.instant_quote_id=l.instant_quote_id JOIN public.pickup_order_assignments a ON a.quote_id=t.id JOIN public.checkout_group_orders g ON g.group_id=l.group_id AND g.order_id=a.order_id WHERE l.group_id=v_group AND t.carrier_name IS NULL AND t.carrier_reference IS NULL AND a.transport_fee=t.transport_fee)<>v_target THEN RAISE EXCEPTION 'Instant origin or carrier evidence mismatch'; END IF;
  IF EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group)
  OR EXISTS(SELECT 1 FROM public.checkout_group_orders g JOIN public.pickup_payment_requests r ON r.order_id=g.order_id WHERE g.group_id=v_group)
  OR EXISTS(SELECT 1 FROM public.checkout_group_orders g JOIN public.pickup_parcels p ON p.order_id=g.order_id WHERE g.group_id=v_group)
  THEN RAISE EXCEPTION 'Preparation created payment or parcel records'; END IF;
  IF EXISTS(SELECT 1 FROM public.products p WHERE p.id=ANY(v_products) AND p.stock IS DISTINCT FROM ((v_before->>p.id::text)::integer-1)) THEN RAISE EXCEPTION 'Stock reservation mismatch'; END IF;
  v_report:=v_report||jsonb_build_object('atomic_order_creation','PASS','stock_deducted_once','PASS','no_payment_or_parcels','PASS','carrier_origin_without_fake_booking','PASS','paid_transport',CASE WHEN v_paid_transport>0 THEN 'PASS' ELSE 'SKIPPED: fixture has zero transportation charges' END);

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
  -- Verify the trusted wrapper recovers the same request without new orders.
  v_replay:=public.pickup_server_prepare_instant_group(v_user,v_key,v_address_id,v_shops,'Rollback test','0240000000',v_total);
  IF v_replay->>'group_id' IS DISTINCT FROM v_group::text OR v_replay->>'already_created' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Trusted server retry mismatch'; END IF;
  -- An unrelated new request key must be rejected before new commercial records.
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_server_prepare_instant_group(v_user,gen_random_uuid(),v_address_id,v_shops,'Rollback test','0240000000',v_total);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Recover the previous instant checkout first' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Overlapping checkout accepted'; END IF;
  v_report:=v_report||jsonb_build_object('trusted_server_retry','PASS','overlapping_checkout_blocked','PASS');
  -- Test cancellation in a nested rollback, then resume the original payment lifecycle.
  BEGIN
   SELECT order_id INTO STRICT v_order FROM public.checkout_group_orders WHERE group_id=v_group ORDER BY order_id LIMIT 1;
   v_rejected:=false;
   BEGIN
    UPDATE public.orders SET status='cancelled',cancelled_at=clock_timestamp(),cancelled_by='buyer' WHERE id=v_order;
   EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Cancel unpaid instant orders through their master checkout' THEN RAISE; END IF;
    v_rejected:=true;
   END;
   IF NOT v_rejected THEN RAISE EXCEPTION 'Individual child cancellation allowed'; END IF;
   PERFORM set_config('request.jwt.claim.sub',v_sellers[1]::text,true);
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_sellers[1],'role','authenticated')::text,true);
   v_rejected:=false;
   BEGIN
    PERFORM public.pickup_cancel_unpaid_instant_group(v_group);
   EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Checkout unavailable' THEN RAISE; END IF;
    v_rejected:=true;
   END;
   IF NOT v_rejected THEN RAISE EXCEPTION 'Cross-account cancellation allowed'; END IF;
   PERFORM set_config('request.jwt.claim.sub',v_user::text,true);
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_user,'role','authenticated')::text,true);
   v_result:=public.pickup_cancel_unpaid_instant_group(v_group);
   IF v_result->>'status' IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Master cancellation failed'; END IF;
   IF (SELECT count(*) FROM public.checkout_group_orders c JOIN public.orders o ON o.id=c.order_id WHERE c.group_id=v_group AND o.status='cancelled')<>v_target THEN RAISE EXCEPTION 'Partial cancellation'; END IF;
   SELECT jsonb_object_agg(id::text,stock) INTO v_after FROM public.products WHERE id=ANY(v_products);
   IF v_before IS DISTINCT FROM v_after THEN RAISE EXCEPTION 'Cancelled inventory not restored'; END IF;
   IF public.pickup_cancel_unpaid_instant_group(v_group)->>'status' IS DISTINCT FROM 'already_cancelled' THEN RAISE EXCEPTION 'Cancellation retry failed'; END IF;
   SELECT jsonb_object_agg(id::text,stock) INTO v_after FROM public.products WHERE id=ANY(v_products);
   IF v_before IS DISTINCT FROM v_after THEN RAISE EXCEPTION 'Cancellation restored stock twice'; END IF;
   IF public.pickup_instant_payment_ui(v_group)->>'payment_status' IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Cancelled UI projection mismatch'; END IF;
   v_report:=v_report||jsonb_build_object('child_cancel_blocked','PASS','cross_account_cancel_blocked','PASS','atomic_unpaid_cancel','PASS','cancel_stock_restored_once','PASS','cancelled_ui_projection','PASS');
   RAISE SQLSTATE 'PZ408' USING MESSAGE='Rollback cancellation test';
  EXCEPTION WHEN SQLSTATE 'PZ408' THEN NULL;
  END;
  -- The database reservation trigger, not just the server precheck, enforces the pilot.
  UPDATE public.pickup_instant_pilot_customers SET expires_at=clock_timestamp()-interval '1 minute' WHERE customer_id=v_user;
  v_rejected:=false;
  BEGIN
   PERFORM public.begin_checkout_group_provider_payment(v_user,v_group,'MTN','0240000000');
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Instant payment pilot unavailable for this account or amount' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected OR EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group) THEN RAISE EXCEPTION 'Expired pilot payment reserved'; END IF;
  UPDATE public.pickup_instant_pilot_customers SET expires_at=clock_timestamp()+interval '30 minutes' WHERE customer_id=v_user;
  v_report:=v_report||jsonb_build_object('database_payment_gate_enforced','PASS');
  -- This claims a reservation in the database only. Do NOT use its reference
  -- or attempt token for any external request.
  v_result:=public.begin_checkout_group_provider_payment(v_user,v_group,'MTN','0240000000');
  IF v_result->>'should_submit' IS DISTINCT FROM 'true' OR v_result->>'stage' IS DISTINCT FROM 'initial_in_flight' OR (v_result->>'amount')::numeric IS DISTINCT FROM v_total THEN RAISE EXCEPTION 'Single seller master reservation mismatch'; END IF;
  IF (SELECT count(*) FROM public.checkout_group_payment_allocations WHERE group_id=v_group)<>v_target OR (SELECT sum(allocated_amount) FROM public.checkout_group_payment_allocations WHERE group_id=v_group) IS DISTINCT FROM v_total THEN RAISE EXCEPTION 'Single seller allocation mismatch'; END IF;
  v_reference:=v_result->>'reference';v_token:=(v_result->>'attempt_token')::uuid;
  IF v_reference IS NULL OR length(v_reference)<>40 OR v_reference !~ '^KVG-PAY-[a-f0-9]{32}$' OR v_token IS NULL THEN RAISE EXCEPTION 'Invalid reservation identifiers'; END IF;
  v_replay:=public.begin_checkout_group_provider_payment(v_user,v_group,'MTN','0240000000');
  IF v_replay->>'should_submit' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Duplicate provider submission allowed'; END IF;
  IF EXISTS(SELECT 1 FROM public.checkout_group_payment_receipts WHERE group_id=v_group) THEN RAISE EXCEPTION 'Unexpected verified receipt'; END IF;
  v_report:=v_report||jsonb_build_object('master_reservation','PASS','payment_allocation','PASS','provider_resubmission_blocked','PASS','no_verified_payment_receipt','PASS');
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_cancel_unpaid_instant_group(v_group);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Payment reserved; reconciliation required' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Cancellation accepted after payment reservation'; END IF;
  v_report:=v_report||jsonb_build_object('reserved_payment_cancel_blocked','PASS');
  -- Owner-scoped recovery must match the reserved group.
  v_original:=public.pickup_recover_instant_group(v_key);
  IF v_original->>'found' IS DISTINCT FROM 'true' OR v_original->>'group_id' IS DISTINCT FROM v_group::text THEN RAISE EXCEPTION 'Request recovery mismatch'; END IF;
  v_original:=public.pickup_instant_payment_ui(v_group);
  IF v_original->>'found' IS DISTINCT FROM 'true' OR v_original->>'reserved' IS DISTINCT FROM 'true' OR v_original->>'start_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Reserved payment UI mismatch'; END IF;
  v_other:=v_sellers[1];
  PERFORM set_config('request.jwt.claim.sub',v_other::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_other,'role','authenticated')::text,true);
  IF public.pickup_recover_instant_group(v_key)->>'found' IS DISTINCT FROM 'false' OR public.pickup_instant_payment_ui(v_group)->>'found' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Cross-account checkout disclosure'; END IF;
  SELECT order_id INTO STRICT v_order FROM public.checkout_group_orders WHERE group_id=v_group AND seller_id=v_other;
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_record_instant_carrier(v_order,'Rollback test carrier','ROLLBACK-ONLY');
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Verified paid instant order required' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Unpaid carrier evidence allowed'; END IF;
  PERFORM set_config('request.jwt.claim.sub',v_user::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_user,'role','authenticated')::text,true);
  v_report:=v_report||jsonb_build_object('owner_recovery','PASS','cross_account_blocked','PASS','unpaid_carrier_blocked','PASS');

  -- Simulated provider stage transitions only. No external request, no actual OTP.
  v_result:=public.complete_checkout_group_provider_attempt(v_group,v_token,'otp_required');
  IF v_result->>'stage' IS DISTINCT FROM 'otp_required' THEN RAISE EXCEPTION 'OTP stage transition failed'; END IF;
  IF public.pickup_instant_payment_ui(v_group)->>'otp_allowed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'OTP availability projection mismatch'; END IF;
  UPDATE public.pickup_instant_pilot_customers SET expires_at=clock_timestamp()-interval '1 minute' WHERE customer_id=v_user;
  v_rejected:=false;
  BEGIN
   PERFORM public.claim_checkout_group_otp_attempt(v_user,v_group);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Instant payment pilot unavailable for this account or amount' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Expired pilot OTP accepted'; END IF;
  UPDATE public.pickup_instant_pilot_customers SET expires_at=clock_timestamp()+interval '30 minutes' WHERE customer_id=v_user;
  v_report:=v_report||jsonb_build_object('database_otp_gate_enforced','PASS');
  v_result:=public.claim_checkout_group_otp_attempt(v_user,v_group);
  IF v_result->>'should_submit' IS DISTINCT FROM 'true' OR v_result->>'stage' IS DISTINCT FROM 'otp_in_flight' THEN RAISE EXCEPTION 'OTP claim failed'; END IF;
  v_token:=(v_result->>'attempt_token')::uuid;
  v_rejected:=false;
  BEGIN
   PERFORM public.claim_checkout_group_otp_attempt(v_user,v_group);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'OTP submission is unavailable' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Duplicate OTP claim accepted'; END IF;
  v_result:=public.complete_checkout_group_provider_attempt(v_group,v_token,'prompt');
  IF v_result->>'stage' IS DISTINCT FROM 'prompt' OR public.pickup_instant_payment_ui(v_group)->>'otp_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Prompt stage transition failed'; END IF;
  v_report:=v_report||jsonb_build_object('otp_claim','PASS','duplicate_otp_blocked','PASS','prompt_transition','PASS');

  -- The next evidence values are synthetic and are valid ONLY in isolated staging.
  IF public.pickup_close_verified_failed_payment(v_reference,v_total,'STAGING-FAILURE')->>'status' IS DISTINCT FROM 'cancellation_required' THEN RAISE EXCEPTION 'Closure permitted without cancellation request'; END IF;
  IF public.pickup_close_verified_failed_payment(v_reference,v_total+0.01,'STAGING-FAILURE')->>'status' IS DISTINCT FROM 'review' THEN RAISE EXCEPTION 'Wrong amount accepted'; END IF;
  PERFORM set_config('request.jwt.claim.sub',v_other::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_other,'role','authenticated')::text,true);
  v_rejected:=false;
  BEGIN
   PERFORM public.pickup_request_instant_cancel(v_group);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Checkout unavailable' THEN RAISE; END IF;
   v_rejected:=true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Cross-account cancellation request accepted'; END IF;
  PERFORM set_config('request.jwt.claim.sub',v_user::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_user,'role','authenticated')::text,true);
  IF public.pickup_request_instant_cancel(v_group)->>'requested' IS DISTINCT FROM 'true' OR public.pickup_instant_cancel_request_status(v_group)->>'requested' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Cancellation request not recorded'; END IF;
  IF public.pickup_close_verified_failed_payment(v_reference,v_total,'STAGING-FAILURE')->>'status' IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Verified failure closure failed'; END IF;
  SELECT jsonb_object_agg(id::text,stock) INTO v_after FROM public.products WHERE id=ANY(v_products);
  IF v_after IS DISTINCT FROM v_before THEN RAISE EXCEPTION 'Closure did not restore inventory'; END IF;
  IF public.pickup_instant_payment_ui(v_group)->>'payment_status' IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Cancelled payment UI mismatch'; END IF;
  IF public.pickup_close_verified_failed_payment(v_reference,v_total,'STAGING-FAILURE')->>'status' IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Closure retry failed'; END IF;
  SELECT jsonb_object_agg(id::text,stock) INTO v_after FROM public.products WHERE id=ANY(v_products);
  IF v_after IS DISTINCT FROM v_before THEN RAISE EXCEPTION 'Closure retry restored inventory twice'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group AND reference=v_reference)
  OR NOT EXISTS(SELECT 1 FROM public.checkout_group_provider_sessions WHERE group_id=v_group)
  OR NOT EXISTS(SELECT 1 FROM public.pickup_instant_payment_closures WHERE group_id=v_group AND reference=v_reference)
  OR (SELECT count(*) FROM public.checkout_group_payment_allocations WHERE group_id=v_group)<>v_target THEN RAISE EXCEPTION 'Original payment history lost'; END IF;
  v_report:=v_report||jsonb_build_object('closure_requires_request','PASS','closure_exact_amount','PASS','cross_account_request_blocked','PASS','verified_failure_cancelled','PASS','closure_stock_restored_once','PASS','closure_ui_cancelled','PASS','payment_history_preserved','PASS');
  -- Explicitly simulate a late receipt in staging; never do this on production.
  v_result:=public.record_verified_checkout_group_payment(v_reference,'STAGING-LATE-'||gen_random_uuid()::text,v_total,'GHS');
  IF v_result->>'status' IS DISTINCT FROM 'review' OR v_result->>'receipt_recorded' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Late receipt not retained for review: %',v_result; END IF;
  IF public.finalize_verified_checkout_group(v_group)->>'status' IS DISTINCT FROM 'review' THEN RAISE EXCEPTION 'Late payment incorrectly finalized'; END IF;
  IF public.pickup_instant_payment_ui(v_group)->>'payment_status' IS DISTINCT FROM 'review' THEN RAISE EXCEPTION 'Late receipt not visible for review'; END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_parcels p JOIN public.checkout_group_orders c ON c.order_id=p.order_id WHERE c.group_id=v_group) THEN RAISE EXCEPTION 'Cancelled order created a parcel'; END IF;
  v_report:=v_report||jsonb_build_object('late_receipt_retained','PASS','late_payment_fulfillment_blocked','PASS');
  RAISE SQLSTATE 'PZ401' USING MESSAGE='Rollback all test orders and flags';
 EXCEPTION WHEN SQLSTATE 'PZ401' THEN NULL;
 END;
 -- PL/pgSQL variables survive the deliberate rollback, records do not.
 IF v_group IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM public.checkout_groups WHERE id=v_group) OR EXISTS(SELECT 1 FROM public.pickup_instant_group_requests WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.pickup_instant_group_quote_links WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.checkout_group_provider_sessions WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.checkout_group_payment_allocations WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.checkout_group_payment_receipts WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.pickup_instant_payment_closures WHERE group_id=v_group) OR EXISTS(SELECT 1 FROM public.pickup_instant_cancel_requests WHERE group_id=v_group) THEN RAISE EXCEPTION 'Test group survived rollback'; END IF;
  SELECT jsonb_object_agg(id::text,stock) INTO v_after FROM public.products WHERE id=ANY(v_products);
  IF v_before IS DISTINCT FROM v_after THEN RAISE EXCEPTION 'Stock not restored by rollback'; END IF;
  v_report:=v_report||jsonb_build_object('order_and_stock_rollback','PASS');
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled AND NOT order_bridge_enabled AND NOT payment_connection_enabled) THEN RAISE EXCEPTION 'Instant flags not restored'; END IF;
 v_report:=v_report||jsonb_build_object('production_flags_restored','PASS','real_payment_test','NOT RUN');
 PERFORM set_config('kivora.closure_report_'||v_target::text,v_report::text,true);
END;
$test$;
SELECT 'single' AS scenario,key AS test,value AS result FROM jsonb_each_text(current_setting('kivora.closure_report_1')::jsonb) UNION ALL SELECT 'multi',key,value FROM jsonb_each_text(current_setting('kivora.closure_report_2')::jsonb) ORDER BY 1,2;
ROLLBACK;
