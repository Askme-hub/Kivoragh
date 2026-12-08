-- Run after 0063. Uses one existing approved in-stock non-food product read-only.
-- Synthetic COD orders reserve stock temporarily; all fixtures roll back. No provider requests. Run during a quiet period.
BEGIN;
CREATE FUNCTION pg_temp.quote_actor(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RESET ROLE;
  IF _uid IS NULL THEN
    PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
    EXECUTE 'SET LOCAL ROLE anon';
  ELSE
    PERFORM set_config('request.jwt.claims',json_build_object('sub',_uid,'role','authenticated')::text,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
  END IF;
END $$;
CREATE FUNCTION pg_temp.quote_expect_error(_sql text,_expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE _sql;
  EXCEPTION WHEN OTHERS THEN
    IF strpos(SQLERRM,_expected)=0 THEN RAISE; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Expected rejection: %',_expected;
END $$;
DO $$
DECLARE
  adm uuid; seller uuid; buyer uuid; product uuid; own uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  st uuid; l uuid; p uuid; offer uuid; next_offer uuid; q uuid; q2 uuid; q3 uuid; cart jsonb; snapshot jsonb; options jsonb; result jsonb; row_data jsonb; phone_test text; total_test numeric; plan jsonb; plan_id_test uuid; priced jsonb; bad_items jsonb; other_quote uuid; other_plan jsonb; expired_quote uuid; cod_order uuid; converted jsonb; upfront_request jsonb; upfront_ref text; original_stock integer;
  d jsonb:='{"business_name":"Rollback Quote Test","contact_phone":"0200000000","region":"Ashanti","district":"Kumasi","town":"Adum","physical_address":"Test address","opening_hours":{"mon":"08:00-18:00"},"operating_days":["mon"],"collection_services":["parcel_collection","cod_collection"]}';
BEGIN
  SELECT user_id INTO adm FROM public.user_roles WHERE role='admin' LIMIT 1;
  SELECT pr.id,pr.seller_id INTO product,seller
    FROM public.products pr JOIN public.seller_profiles sp ON sp.user_id=pr.seller_id JOIN public.storefront_product_prices v ON v.id=pr.id
    WHERE pr.approval_status='approved' AND pr.stock>=1 AND sp.status='approved'
      AND v.price BETWEEN 0.01 AND 200 AND v.price=round(v.price,2) AND v.price_status IN ('regular','promotion')
      AND public.is_approved_seller(pr.seller_id) AND pr.seller_id<>adm
      AND NOT public.has_role(pr.seller_id,'admin')
      AND NOT EXISTS(SELECT 1 FROM public.food_seller_settings f WHERE f.seller_id=pr.seller_id AND f.is_food_seller)
    LIMIT 1;
  SELECT pr.id INTO buyer FROM public.profiles pr JOIN auth.users u ON u.id=pr.id
    WHERE pr.id<>seller AND pr.id<>adm
      AND NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments a WHERE a.customer_id=pr.id)
      AND NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.user_id=pr.id AND o.payment_method='cod' AND (o.status NOT IN ('cancelled','delivered','completed') OR (o.status IN ('delivered','completed') AND o.payment_status IS DISTINCT FROM 'paid')))
      AND NOT EXISTS(SELECT 1 FROM public.order_issues i JOIN public.orders o ON o.id=i.order_id WHERE o.user_id=pr.id AND i.status='open') LIMIT 1;
  IF adm IS NULL OR product IS NULL OR buyer IS NULL THEN
    RAISE EXCEPTION 'Test requires an approved in-stock product from a non-food seller, an admin and a separate customer account';
  END IF;
  SELECT to_jsonb(pr) INTO snapshot FROM public.products pr WHERE pr.id=product;
  cart:=jsonb_build_array(jsonb_build_object('product_id',product,'qty',1,'price',0));
  IF (SELECT quote_requests_enabled FROM public.pickup_settings WHERE id=true) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Quote feature must remain disabled before release';
  END IF;
  PERFORM pg_temp.quote_actor(own);
  st:=public.pickup_save_application(NULL,d);
  PERFORM public.pickup_submit_application(st);
  PERFORM pg_temp.quote_actor(adm);
  PERFORM public.pickup_admin_review(st,'approve');
  PERFORM public.pickup_set_marketplace_fee_limit(20);
  PERFORM pg_temp.quote_actor(own);
  l:=public.pickup_publish_listing(st,'0200000001',3,5,8,2);
  PERFORM pg_temp.quote_actor(seller);
  p:=public.pickup_request_priced_partnership(st,l,NULL);
  SELECT id INTO offer FROM public.pickup_partnership_offers WHERE partnership_id=p;
  PERFORM pg_temp.quote_actor(buyer);
  options:=public.pickup_quote_options(cart);
  IF options->>'enabled'<>'false' OR jsonb_array_length(options->'stations')<>0 THEN RAISE EXCEPTION 'Quote discovery gate bypass'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_request_transport_quote(%L,%L::jsonb)',st,cart),'Partner pickup quotes are disabled');
  RESET ROLE;
  UPDATE public.pickup_settings SET quote_requests_enabled=true WHERE id=true;
  PERFORM pg_temp.quote_actor(buyer);
  options:=public.pickup_quote_options(cart);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(options->'stations') s WHERE s->>'station_id'=st::text) THEN RAISE EXCEPTION 'Unaccepted partnership exposed'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_request_transport_quote(%L,%L::jsonb)',st,cart),'Active partnership required');
  PERFORM pg_temp.quote_actor(own);
  PERFORM public.pickup_respond_to_offer(offer,'accepted');
  PERFORM pg_temp.quote_actor(NULL);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_quote_options(%L::jsonb)',cart),'permission denied');
  PERFORM pg_temp.quote_actor(buyer);
  options:=public.pickup_quote_options(cart);
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(options->'stations') s WHERE s->>'station_id'=st::text AND (s->>'small_fee')::numeric=3) THEN RAISE EXCEPTION 'Active station not discoverable'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_request_transport_quote(%L,%L::jsonb)',st,cart||cart),'Invalid or duplicate quote item');
  q:=public.pickup_request_transport_quote(st,cart);
  IF public.pickup_request_transport_quote(st,cart) IS DISTINCT FROM q THEN RAISE EXCEPTION 'Identical quote retry duplicated request'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_answer_transport_quote(%L,''quote'',''small'',10,''Carrier'',''REF'')',q),'Quote unavailable');
  PERFORM pg_temp.quote_actor(outsider);
  result:=public.pickup_transport_quote_workspace('customer',0);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(result->'quotes') x WHERE x->>'id'=q::text) THEN RAISE EXCEPTION 'Outsider can see quote'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_cancel_transport_quote(%L)',q),'Quote unavailable');
  PERFORM pg_temp.quote_expect_error('SELECT * FROM public.pickup_transport_quotes','permission denied');
  PERFORM pg_temp.quote_actor(own);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_answer_transport_quote(%L,''quote'',''small'',10,''Carrier'',''REF'')',q),'Quote unavailable');
  PERFORM pg_temp.quote_actor(seller);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_answer_transport_quote(%L,''quote'',''small'',-1,''Carrier'',''REF'')',q),'Enter actual carrier cost');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_answer_transport_quote(%L,''quote'',''small'',10,''Carrier'','''')',q),'Enter actual carrier cost');
  IF public.pickup_answer_transport_quote(q,'quote','medium',12.50,'Test Carrier','TEST-REF')<>'quoted' THEN RAISE EXCEPTION 'Quote failed'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_answer_transport_quote(%L,''quote'',''small'',0,''Carrier'',''REF'')',q),'Quote request closed');
  result:=public.pickup_transport_quote_workspace('seller',0);
  SELECT x INTO row_data FROM jsonb_array_elements(result->'quotes') x WHERE x->>'id'=q::text;
  IF row_data IS NULL OR (row_data->>'handling_fee')::numeric IS DISTINCT FROM 5::numeric
    OR (row_data->>'delivery_total')::numeric IS DISTINCT FROM 17.50::numeric
    OR row_data->>'carrier_reference' IS DISTINCT FROM 'TEST-REF'
    OR row_data->'items'->0 ? 'price' OR row_data ? 'customer_id' THEN RAISE EXCEPTION 'Seller quote snapshot incorrect'; END IF;
  PERFORM pg_temp.quote_actor(buyer);
  result:=public.pickup_transport_quote_workspace('customer',0);
  SELECT x INTO row_data FROM jsonb_array_elements(result->'quotes') x WHERE x->>'id'=q::text;
  IF row_data IS NULL OR row_data->>'status'<>'quoted' OR row_data->>'carrier_reference' IS NOT NULL
    OR (row_data->>'delivery_total')::numeric IS DISTINCT FROM 17.50::numeric THEN RAISE EXCEPTION 'Customer quote projection incorrect'; END IF;
  result:=public.pickup_cod_eligibility(q,'0240000000');
  IF result->>'reason' IS DISTINCT FROM 'disabled' THEN RAISE EXCEPTION 'COD master gate bypass'; END IF;
  RESET ROLE;
  IF (SELECT partner_cod_checkout_enabled FROM public.pickup_settings WHERE id=true) IS DISTINCT FROM false THEN RAISE EXCEPTION 'COD checkout must remain disabled'; END IF;
  UPDATE public.pickup_settings SET cod_enabled=true,first_time_cod_limit=300 WHERE id=true;
  PERFORM pg_temp.quote_actor(buyer);
  IF public.pickup_cod_eligibility(q,'0240000000')->>'reason' IS DISTINCT FROM 'prepaid_only' THEN RAISE EXCEPTION 'Default COD opt-in bypass'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_set_cod_policy(%L,''limited_full_cod'',300)',p),'Seller partnership unavailable');
  PERFORM pg_temp.quote_actor(seller);
  PERFORM public.pickup_set_cod_policy(p,'transport_prepaid',300);
  result:=public.pickup_cod_policy_workspace(0);
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result->'partnerships') x WHERE x->>'partnership_id'=p::text
    AND x->>'mode'='transport_prepaid' AND (x->>'cod_fee')::numeric=2 AND (x->>'maximum_total')::numeric=300)
    OR result->>'checkout_enabled' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Seller policy projection mismatch'; END IF;
  PERFORM pg_temp.quote_expect_error('SELECT * FROM public.pickup_cod_policies','permission denied');
  RESET ROLE;
  -- Unique temporary verified-phone fixture; no actual SMS request.
  SELECT '23324'||lpad(n::text,7,'0') INTO phone_test FROM generate_series(8000000,8000999) n
    WHERE NOT EXISTS(SELECT 1 FROM public.phone_verifications v WHERE v.phone='23324'||lpad(n::text,7,'0')) LIMIT 1;
  IF phone_test IS NULL THEN RAISE EXCEPTION 'No unused fixture phone'; END IF;
  PERFORM pg_temp.quote_actor(buyer);
  IF public.pickup_cod_eligibility(q,phone_test)->>'reason' IS DISTINCT FROM 'phone_verification_required' THEN RAISE EXCEPTION 'Unverified phone accepted'; END IF;
  RESET ROLE;
  INSERT INTO public.phone_verifications(user_id,phone,code_hash,expires_at,verified_at)
    VALUES(buyer,phone_test,repeat('a',64),now()+interval '5 minutes',now());
  PERFORM pg_temp.quote_actor(buyer);
  result:=public.pickup_cod_eligibility(q,phone_test);
  total_test:=(result->>'total')::numeric;
  IF result->>'eligible' IS DISTINCT FROM 'true' OR result->>'checkout_enabled' IS DISTINCT FROM 'false'
    OR result->>'trusted_customer' IS DISTINCT FROM 'false' OR (result->>'upfront')::numeric IS DISTINCT FROM 12.50::numeric
    OR (result->>'due_at_station')::numeric IS DISTINCT FROM total_test-12.50
    OR total_test IS DISTINCT FROM (result->>'product_subtotal')::numeric+19.50
    THEN RAISE EXCEPTION 'Transport-prepaid COD estimate mismatch'; END IF;
  -- Review totals independently, then reserve a plan. No actual order or payment.
  priced:=public.pickup_review_quote_checkout(q)->'items';
  IF priced IS NULL OR jsonb_array_length(priced)<>1 THEN RAISE EXCEPTION 'Price review fixture missing'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_prepare_cod_plan(%L,%L,''transport_prepaid'',%L,12.50,%L::jsonb)',q,phone_test,total_test,priced),'COD preparation is disabled');
  RESET ROLE;
  UPDATE public.pickup_settings SET partner_cod_preparation_enabled=true WHERE id=true;
  PERFORM pg_temp.quote_actor(buyer);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_prepare_cod_plan(%L,%L,''transport_prepaid'',%L,12.50,%L::jsonb)',q,phone_test,total_test+1,priced),'COD prices or payment split changed');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_prepare_cod_plan(%L,%L,''transport_prepaid'',%L,0,%L::jsonb)',q,phone_test,total_test,priced),'COD prices or payment split changed');
  bad_items:=jsonb_set(priced,'{0,price}',to_jsonb((priced->0->>'price')::numeric+1));
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_prepare_cod_plan(%L,%L,''transport_prepaid'',%L,12.50,%L::jsonb)',q,phone_test,total_test,bad_items),'COD prices or payment split changed');
  plan:=public.pickup_prepare_cod_plan(q,phone_test,'transport_prepaid',total_test,12.50,priced);
  plan_id_test:=(plan->>'plan_id')::uuid;
  IF plan_id_test IS NULL OR plan->>'status' IS DISTINCT FROM 'prepared' OR plan->>'payment_authorized' IS DISTINCT FROM 'false'
    OR plan->>'checkout_enabled' IS DISTINCT FROM 'false' OR (plan->>'upfront')::numeric IS DISTINCT FROM 12.50::numeric
    OR (plan->>'due_at_station')::numeric IS DISTINCT FROM total_test-12.50
    OR plan ? 'verified_phone' OR plan ? 'customer_id' OR plan ? 'carrier_reference'
    OR (plan->>'expires_at')::timestamptz>clock_timestamp()+interval '15 minutes'
    THEN RAISE EXCEPTION 'COD preparation snapshot mismatch'; END IF;
  IF (public.pickup_prepare_cod_plan(q,phone_test,'transport_prepaid',total_test,12.50,priced)->>'plan_id')::uuid IS DISTINCT FROM plan_id_test
    THEN RAISE EXCEPTION 'COD preparation replay duplicated'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_prepare_cod_plan(%L,%L,''transport_prepaid'',%L,0,%L::jsonb)',q,phone_test,total_test,priced),'COD preparation details are locked');
  PERFORM pg_temp.quote_expect_error('SELECT * FROM public.pickup_cod_checkout_plans','permission denied');
  PERFORM pg_temp.quote_actor(outsider);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_customer_cod_plan(%L)',q),'Quote unavailable');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_cancel_cod_plan(%L)',q),'Quote unavailable');
  RESET ROLE;
  -- Test conversion in a subtransaction so the original preparation
  -- regression can continue unchanged. All simulated records roll back.
  SELECT stock INTO original_stock FROM public.products WHERE id=product;
  PERFORM pg_temp.quote_actor(buyer);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_convert_cod_plan(%L,''Test Customer'')',plan_id_test),'COD order conversion is disabled');
  RESET ROLE;
  BEGIN
    UPDATE public.pickup_settings SET partner_cod_checkout_enabled=true,parcel_operations_enabled=true,
      collection_verification_enabled=true,verification_method='otp' WHERE id=true;
    PERFORM pg_temp.quote_actor(outsider);
    PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_convert_cod_plan(%L,''Test Customer'')',plan_id_test),'COD preparation unavailable');
    PERFORM pg_temp.quote_actor(buyer);
    converted:=public.pickup_convert_cod_plan(plan_id_test,'Test Customer');
    cod_order:=(converted->>'order_id')::uuid;
    IF cod_order IS NULL OR converted->>'already_created' IS DISTINCT FROM 'false' OR converted->>'payment_authorized' IS DISTINCT FROM 'false'
      THEN RAISE EXCEPTION 'COD conversion response mismatch'; END IF;
    converted:=public.pickup_convert_cod_plan(plan_id_test,'Test Customer');
    IF converted->>'order_id' IS DISTINCT FROM cod_order::text OR converted->>'already_created' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Duplicate COD conversion'; END IF;
    other_plan:=public.pickup_customer_cod_plan(q);
    IF other_plan->'plan'->>'status' IS DISTINCT FROM 'converted' OR other_plan->'plan'->>'order_id' IS DISTINCT FROM cod_order::text THEN RAISE EXCEPTION 'Converted plan recovery failed'; END IF;
    PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_cancel_cod_plan(%L)',q),'COD plan converted');
    PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_cancel_transport_quote(%L)',q),'Quote is assigned to an order');
    PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_reserve_cod_upfront(%L,%L,''MTN'',%L)',buyer,cod_order,phone_test),'permission denied');
    RESET ROLE;
    IF (SELECT stock FROM public.products WHERE id=product) IS DISTINCT FROM original_stock-1
      OR NOT EXISTS(SELECT 1 FROM public.orders WHERE id=cod_order AND payment_method='cod' AND payment_status='pending'
        AND status='pending_payment' AND total=total_test AND shipping_fee=19.50 AND payment_reference IS NULL AND coalesce(amount_paid,0)=0)
      OR NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE order_id=cod_order AND cod_fee=2 AND order_total=total_test)
      OR NOT EXISTS(SELECT 1 FROM public.pickup_cod_orders WHERE order_id=cod_order AND upfront=12.50 AND due_at_station=total_test-12.50)
      OR EXISTS(SELECT 1 FROM public.pickup_parcels WHERE order_id=cod_order)
      THEN RAISE EXCEPTION 'COD order or stock reservation mismatch'; END IF;
    PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_reserve_cod_upfront(%L,%L,''MTN'',%L)',buyer,cod_order,phone_test),'COD upfront reservation is disabled');
    -- Before an upfront reservation, cancellation returns inventory.
    BEGIN
      UPDATE public.orders SET status='cancelled' WHERE id=cod_order;
      IF (SELECT stock FROM public.products WHERE id=product) IS DISTINCT FROM original_stock THEN RAISE EXCEPTION 'COD cancellation did not restore stock'; END IF;
      RAISE EXCEPTION USING ERRCODE='PZ064',MESSAGE='Rollback cancellation fixture';
    EXCEPTION WHEN SQLSTATE 'PZ064' THEN NULL;
    END;
    UPDATE public.pickup_settings SET partner_cod_upfront_enabled=true,partner_checkout_enabled=true,partner_payment_enabled=true WHERE id=true;
    PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_reserve_cod_upfront(%L,%L,''MTN'',''0240000000'')',buyer,cod_order),'Use the verified COD phone');
    PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_claim_payment_request(%L,%L,''MTN'',%L)',buyer,cod_order,phone_test),'Order requires support review');
    EXECUTE 'SET LOCAL ROLE service_role';
    upfront_request:=public.pickup_reserve_cod_upfront(buyer,cod_order,'MTN',phone_test);
    upfront_ref:=upfront_request->>'reference';
    IF upfront_ref IS NULL OR (upfront_request->>'amount')::numeric IS DISTINCT FROM 12.50::numeric
      OR upfront_request->>'should_submit' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'COD upfront reservation mismatch'; END IF;
    upfront_request:=public.pickup_reserve_cod_upfront(buyer,cod_order,'AT',phone_test);
    IF upfront_request->>'reference' IS DISTINCT FROM upfront_ref OR upfront_request->>'already_reserved' IS DISTINCT FROM 'true'
      OR upfront_request->>'should_submit' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Upfront reservation replay failed'; END IF;
    PERFORM pg_temp.quote_expect_error(format('SELECT public.finalize_verified_order_payment(%L,%L,12.50)',cod_order,upfront_ref),'Payment reference mismatch');
    RESET ROLE;
    PERFORM pg_temp.quote_expect_error(format('UPDATE public.orders SET status=''cancelled'' WHERE id=%L',cod_order),'COD order requires dedicated');
    PERFORM pg_temp.quote_expect_error(format('UPDATE public.order_items SET fulfillment_status=''delivered'' WHERE order_id=%L',cod_order),'Use the pickup parcel workflow');
    PERFORM pg_temp.quote_actor(buyer);
    other_plan:=public.pickup_customer_cod_order(cod_order);
    IF other_plan->>'partner_cod' IS DISTINCT FROM 'true' OR other_plan->>'request_reserved' IS DISTINCT FROM 'true'
      OR other_plan->>'payment_authorized' IS DISTINCT FROM 'false' OR other_plan ? 'reference' OR other_plan ? 'payer'
      THEN RAISE EXCEPTION 'COD order recovery projection mismatch'; END IF;
    RESET ROLE;
    IF EXISTS(SELECT 1 FROM public.pickup_payment_requests WHERE order_id=cod_order) OR EXISTS(SELECT 1 FROM public.pickup_parcels WHERE order_id=cod_order)
      OR EXISTS(SELECT 1 FROM public.order_items WHERE order_id=cod_order AND seller_net IS NOT NULL)
      THEN RAISE EXCEPTION 'COD reservation triggered ordinary payment or earnings'; END IF;
    RAISE EXCEPTION USING ERRCODE='PZ063',MESSAGE='Rollback COD order fixture';
  EXCEPTION WHEN SQLSTATE 'PZ063' THEN NULL;
  END;
  RESET ROLE;
  IF (SELECT stock FROM public.products WHERE id=product) IS DISTINCT FROM original_stock THEN RAISE EXCEPTION 'Conversion fixture did not roll back'; END IF;
  -- A second quote for the same buyer tests risk exclusion, not quote rate limits.
  INSERT INTO public.pickup_transport_quotes(customer_id,seller_id,station_id,partnership_id,accepted_offer_id,items,status,
    request_expires_at,parcel_size,handling_fee,transport_fee,carrier_name,carrier_reference,quoted_at,quote_expires_at)
  SELECT customer_id,seller_id,station_id,partnership_id,accepted_offer_id,items,'quoted',
    clock_timestamp()+interval '24 hours',parcel_size,handling_fee,transport_fee,carrier_name,carrier_reference,clock_timestamp(),clock_timestamp()+interval '24 hours'
  FROM public.pickup_transport_quotes WHERE id=q RETURNING id INTO other_quote;
  PERFORM pg_temp.quote_actor(buyer);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_prepare_cod_plan(%L,%L,''transport_prepaid'',%L,12.50,%L::jsonb)',other_quote,phone_test,total_test,priced),'An active COD preparation already exists');
  RESET ROLE;
  -- Existing prepaid creation cannot race the prepared COD quote.
  UPDATE public.pickup_settings SET partner_checkout_enabled=true,parcel_operations_enabled=true,collection_verification_enabled=true,verification_method='otp' WHERE id=true;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_prepare_quoted_order(%L,%L,%L,%L::jsonb,''Test customer'',%L)',buyer,q,total_test-2,priced,phone_test),'Cancel the active COD preparation before starting prepaid checkout');
  UPDATE public.pickup_settings SET partner_checkout_enabled=false,parcel_operations_enabled=false,collection_verification_enabled=false,partner_cod_preparation_enabled=false WHERE id=true;
  PERFORM pg_temp.quote_actor(buyer);
  other_plan:=public.pickup_customer_cod_plan(q);
  IF other_plan->>'preparation_enabled' IS DISTINCT FROM 'false' OR other_plan->'plan'->>'plan_id' IS DISTINCT FROM plan_id_test::text THEN RAISE EXCEPTION 'Closed preparation gate hid existing plan'; END IF;
  IF public.pickup_cancel_cod_plan(q) IS DISTINCT FROM 'cancelled' OR public.pickup_cancel_cod_plan(q) IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'COD cancellation replay failed'; END IF;
  RESET ROLE;
  UPDATE public.pickup_settings SET partner_cod_preparation_enabled=true WHERE id=true;
  PERFORM pg_temp.quote_actor(buyer);
  other_plan:=public.pickup_prepare_cod_plan(other_quote,phone_test,'transport_prepaid',total_test,12.50,priced);
  IF other_plan->>'status' IS DISTINCT FROM 'prepared' OR other_plan->>'plan_id'=plan_id_test::text THEN RAISE EXCEPTION 'Cancellation did not release risk slot'; END IF;
  -- Execute the volatile cancellation in its own SQL statement before reading
  -- the STABLE workspace. A STABLE function in the same expression may see
  -- the statement's pre-cancellation snapshot.
  IF public.pickup_cancel_transport_quote(other_quote) IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION 'Quote cancellation RPC failed';
  END IF;
  other_plan:=public.pickup_customer_cod_plan(other_quote);
  IF other_plan->'plan'->>'status' IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION 'Quote cancellation did not close COD preparation: %',other_plan->'plan'->>'status';
  END IF;
  RESET ROLE;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_cod_checkout_plans WHERE quote_id=other_quote AND cancelled_at IS NOT NULL)
    OR NOT EXISTS(SELECT 1 FROM public.pickup_transport_quotes WHERE id=other_quote AND status='cancelled') THEN
    RAISE EXCEPTION 'Quote and COD cancellation were not persisted together';
  END IF;
  PERFORM pg_temp.quote_actor(buyer);
  IF public.pickup_cancel_transport_quote(other_quote) IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION 'Quote cancellation replay failed';
  END IF;
  RESET ROLE;
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.pickup_cod_checkout_plans SET upfront=0 WHERE id=%L',plan_id_test),'COD preparation is immutable');
  IF EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE quote_id IN (q,other_quote)) THEN RAISE EXCEPTION 'COD preparation created an order'; END IF;
  PERFORM pg_temp.quote_actor(buyer);
  RESET ROLE;
  BEGIN
    INSERT INTO public.phone_verifications(user_id,phone,code_hash,expires_at,verified_at)
      VALUES(adm,phone_test,repeat('b',64),now()+interval '5 minutes',now());
    PERFORM pg_temp.quote_actor(buyer);
    IF public.pickup_cod_eligibility(q,phone_test)->>'reason' IS DISTINCT FROM 'phone_verification_required' THEN RAISE EXCEPTION 'Shared recently verified phone accepted'; END IF;
    RESET ROLE;
    RAISE EXCEPTION USING ERRCODE='PZ061',MESSAGE='Rollback shared phone fixture';
  EXCEPTION WHEN SQLSTATE 'PZ061' THEN NULL;
  END;
  UPDATE public.pickup_settings SET first_time_cod_limit=0 WHERE id=true;
  PERFORM pg_temp.quote_actor(buyer);
  IF public.pickup_cod_eligibility(q,phone_test)->>'reason' IS DISTINCT FROM 'first_time_limit' THEN RAISE EXCEPTION 'First-time platform cap bypass'; END IF;
  RESET ROLE;
  UPDATE public.pickup_settings SET first_time_cod_limit=300 WHERE id=true;
  PERFORM pg_temp.quote_actor(seller);
  PERFORM public.pickup_set_cod_policy(p,'trusted_full_cod',300);
  PERFORM pg_temp.quote_actor(buyer);
  IF public.pickup_cod_eligibility(q,phone_test)->>'reason' IS DISTINCT FROM 'trusted_customer_required' THEN RAISE EXCEPTION 'First-time trusted-only bypass'; END IF;
  PERFORM pg_temp.quote_actor(seller);
  PERFORM public.pickup_set_cod_policy(p,'limited_full_cod',1);
  PERFORM pg_temp.quote_actor(buyer);
  IF public.pickup_cod_eligibility(q,phone_test)->>'reason' IS DISTINCT FROM 'seller_limit' THEN RAISE EXCEPTION 'Seller cap bypass'; END IF;
  PERFORM pg_temp.quote_actor(seller);
  PERFORM public.pickup_set_cod_policy(p,'limited_full_cod',300);
  PERFORM pg_temp.quote_actor(buyer);
  result:=public.pickup_cod_eligibility(q,phone_test);
  IF result->>'eligible' IS DISTINCT FROM 'true' OR result->>'checkout_enabled' IS DISTINCT FROM 'false'
    OR (result->>'upfront')::numeric IS DISTINCT FROM 0::numeric OR (result->>'due_at_station')::numeric IS DISTINCT FROM total_test
    THEN RAISE EXCEPTION 'Limited full COD estimate mismatch'; END IF;
  -- A new quote can prepare full COD with zero upfront, without creating payment.
  RESET ROLE;
  INSERT INTO public.pickup_transport_quotes(customer_id,seller_id,station_id,partnership_id,accepted_offer_id,items,status,
    request_expires_at,parcel_size,handling_fee,transport_fee,carrier_name,carrier_reference,quoted_at,quote_expires_at)
  SELECT customer_id,seller_id,station_id,partnership_id,accepted_offer_id,items,'quoted',
    clock_timestamp()+interval '24 hours',parcel_size,handling_fee,transport_fee,carrier_name,carrier_reference,clock_timestamp(),clock_timestamp()+interval '24 hours'
  FROM public.pickup_transport_quotes WHERE id=q RETURNING id INTO expired_quote;
  PERFORM pg_temp.quote_actor(buyer);
  other_plan:=public.pickup_prepare_cod_plan(expired_quote,phone_test,'limited_full_cod',total_test,0,priced);
  IF (other_plan->>'upfront')::numeric IS DISTINCT FROM 0::numeric OR (other_plan->>'due_at_station')::numeric IS DISTINCT FROM total_test
    OR other_plan->>'payment_authorized' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Full COD plan mismatch'; END IF;
  -- Full COD creates no upfront payment reservation.
  RESET ROLE;
  BEGIN
    UPDATE public.pickup_settings SET partner_cod_checkout_enabled=true,partner_cod_upfront_enabled=true,
      parcel_operations_enabled=true,collection_verification_enabled=true,verification_method='otp' WHERE id=true;
    PERFORM pg_temp.quote_actor(buyer);
    converted:=public.pickup_convert_cod_plan((other_plan->>'plan_id')::uuid,'Test Customer');
    cod_order:=(converted->>'order_id')::uuid;
    RESET ROLE;
    upfront_request:=public.pickup_reserve_cod_upfront(buyer,cod_order,'MTN',phone_test);
    IF (upfront_request->>'amount')::numeric IS DISTINCT FROM 0::numeric OR upfront_request->>'should_submit' IS DISTINCT FROM 'false'
      OR EXISTS(SELECT 1 FROM public.pickup_cod_upfront_requests WHERE order_id=cod_order) THEN RAISE EXCEPTION 'Full COD reserved a provider request'; END IF;
    RAISE EXCEPTION USING ERRCODE='PZ065',MESSAGE='Rollback full COD fixture';
  EXCEPTION WHEN SQLSTATE 'PZ065' THEN NULL;
  END;
  PERFORM pg_temp.quote_actor(buyer);
  PERFORM public.pickup_cancel_cod_plan(expired_quote);
  PERFORM pg_temp.quote_actor(outsider);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_cod_eligibility(%L,%L)',q,phone_test),'Quote unavailable');
  PERFORM pg_temp.quote_actor(own);
  next_offer:=public.pickup_propose_partnership_rates(p,offer,4,6,9,3);
  PERFORM pg_temp.quote_actor(seller);
  PERFORM public.pickup_respond_to_offer(next_offer,'accepted');
  result:=public.pickup_cod_policy_workspace(0);
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result->'partnerships') x WHERE x->>'partnership_id'=p::text
    AND x->>'mode'='prepaid_only' AND x->>'agreement_changed'='true') THEN RAISE EXCEPTION 'Changed agreement retained opt-in'; END IF;
  PERFORM pg_temp.quote_actor(buyer);
  IF public.pickup_cod_eligibility(q,phone_test)->>'reason' IS DISTINCT FROM 'prepaid_only' THEN RAISE EXCEPTION 'Changed agreement enabled stale COD'; END IF;
  RESET ROLE;
  IF EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE quote_id IN(q,other_quote,expired_quote)) OR EXISTS(SELECT 1 FROM public.pickup_parcels WHERE station_id=st)
    OR (SELECT to_jsonb(pr) FROM public.products pr WHERE pr.id=product) IS DISTINCT FROM snapshot THEN RAISE EXCEPTION 'Eligibility preview changed commercial state'; END IF;
  RAISE NOTICE 'PASS: COD order conversion, stock reservation and rollback, isolated upfront reservation, no provider authorization, full COD and legacy preparation protections';
END $$;
ROLLBACK;
