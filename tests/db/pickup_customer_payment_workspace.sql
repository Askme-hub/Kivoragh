-- Run after 0055. Uses one existing approved in-stock non-food product read-only.
-- Creates one synthetic pending order and immutable assignment inside rollback.
-- No provider requests. Isolates named INSERT triggers to avoid inventory/notification side effects.
-- Run in a quiet period; use a real in-stock product only as read-only pricing data.
BEGIN;
SET LOCAL lock_timeout='5s';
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
  st uuid; l uuid; p uuid; offer uuid; next_offer uuid; q uuid; q2 uuid; q3 uuid; cart jsonb; snapshot jsonb; options jsonb; result jsonb; row_data jsonb; checkout jsonb; prepared jsonb; retry_result jsonb; item_prices jsonb; bad_items jsonb; order_id_test uuid; total_due numeric; reservation jsonb; recovered jsonb; payment_ref text; initial_token uuid; otp_token uuid; stale_token uuid; attempt int; otp_claim jsonb; provider_stage text; ordinary_id uuid;
  d jsonb:='{"business_name":"Rollback Quote Test","contact_phone":"0200000000","region":"Ashanti","district":"Kumasi","town":"Adum","physical_address":"Test address","opening_hours":{"mon":"08:00-18:00"},"operating_days":["mon"],"collection_services":["parcel_collection"]}';
BEGIN
  SELECT user_id INTO adm FROM public.user_roles WHERE role='admin' LIMIT 1;
  SELECT pr.id,pr.seller_id INTO product,seller
    FROM public.products pr JOIN public.seller_profiles sp ON sp.user_id=pr.seller_id
    JOIN public.storefront_product_prices v ON v.id=pr.id
    WHERE pr.approval_status='approved' AND pr.stock>=1
      AND v.price_status IN ('regular','promotion') AND v.price IS NOT NULL AND v.price>=0 AND v.price=round(v.price,2) AND sp.status='approved'
      AND public.is_approved_seller(pr.seller_id) AND pr.seller_id<>adm
      AND NOT public.has_role(pr.seller_id,'admin')
      AND NOT EXISTS(SELECT 1 FROM public.food_seller_settings f WHERE f.seller_id=pr.seller_id AND f.is_food_seller)
    LIMIT 1;
  SELECT pr.id INTO buyer FROM public.profiles pr JOIN auth.users u ON u.id=pr.id
    WHERE pr.id<>seller AND pr.id<>adm LIMIT 1;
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
  l:=public.pickup_publish_listing(st,'0200000001',3,5,8);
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
  checkout:=public.pickup_review_quote_checkout(q);
  total_due:=(checkout->>'total')::numeric;
  item_prices:=checkout->'items';
  IF checkout->>'enabled'<>'false' OR checkout->>'already_prepared'<>'false'
    OR (checkout->>'handling_fee')::numeric IS DISTINCT FROM 5::numeric
    OR (checkout->>'transport_fee')::numeric IS DISTINCT FROM 12.50::numeric
    OR total_due IS DISTINCT FROM ((checkout->>'product_subtotal')::numeric+17.50)
    OR checkout ? 'carrier_reference' THEN RAISE EXCEPTION 'Checkout review mismatch'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_prepare_quoted_order(%L,%L,%L,%L::jsonb,''Test customer'',''0200000000'')',buyer,q,total_due,item_prices),'permission denied');
  PERFORM pg_temp.quote_actor(seller);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_review_quote_checkout(%L)',q),'Quote unavailable');
  PERFORM pg_temp.quote_actor(outsider);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_review_quote_checkout(%L)',q),'Quote unavailable');
  RESET ROLE;
  IF (SELECT partner_checkout_enabled FROM public.pickup_settings WHERE id=true) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Partner checkout must remain disabled before release';
  END IF;
  IF has_function_privilege('authenticated','public.pickup_prepare_quoted_order(uuid,uuid,numeric,jsonb,text,text)','EXECUTE')
    OR has_function_privilege('anon','public.pickup_prepare_quoted_order(uuid,uuid,numeric,jsonb,text,text)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.pickup_prepare_quoted_order(uuid,uuid,numeric,jsonb,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Order preparation grants incorrect'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_prepare_quoted_order(%L,%L,%L,%L::jsonb,''Test customer'',''0200000000'')',buyer,q,total_due,item_prices),'Partner checkout is disabled');
  UPDATE public.pickup_settings SET partner_checkout_enabled=true,parcel_operations_enabled=true,collection_verification_enabled=true,verification_method='otp' WHERE id=true;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_prepare_quoted_order(%L,%L,%L,%L::jsonb,''Test customer'',''0200000000'')',outsider,q,total_due,item_prices),'Quote unavailable');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_prepare_quoted_order(%L,%L,%L,%L::jsonb,''Test customer'',''0200000000'')',buyer,q,total_due-1,item_prices),'Checkout total changed');
  bad_items:=jsonb_set(item_prices,'{0,price}',to_jsonb((item_prices->0->>'price')::numeric+1));
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_prepare_quoted_order(%L,%L,%L,%L::jsonb,''Test customer'',''0200000000'')',buyer,q,total_due,bad_items),'Item prices or quantities changed');
  IF EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE quote_id=q) THEN RAISE EXCEPTION 'Rejected checkout persisted assignment'; END IF;

  -- Preserve existing inventory and notification state. These named trigger
  -- changes are local to the locked transaction and rolled back with fixtures.
  LOCK TABLE public.orders,public.order_items IN SHARE ROW EXCLUSIVE MODE;
  ALTER TABLE public.orders DISABLE TRIGGER trg_order_status;
  ALTER TABLE public.order_items DISABLE TRIGGER trg_decrement_stock;
  ALTER TABLE public.order_items DISABLE TRIGGER trg_notify_new_order;
  -- Keep seller attribution, financial integrity and all foreign keys enabled.
  EXECUTE 'SET LOCAL ROLE service_role';
  prepared:=public.pickup_prepare_quoted_order(buyer,q,total_due,item_prices,'Test customer','0200000000');
  order_id_test:=(prepared->>'order_id')::uuid;
  retry_result:=public.pickup_prepare_quoted_order(buyer,q,total_due,item_prices,'Test customer','0200000000');
  IF order_id_test IS NULL OR prepared->>'already_prepared'<>'false'
    OR retry_result->>'already_prepared'<>'true' OR retry_result->>'order_id' IS DISTINCT FROM order_id_test::text
    THEN RAISE EXCEPTION 'Checkout idempotence failed'; END IF;
  RESET ROLE;
  ALTER TABLE public.order_items ENABLE TRIGGER trg_notify_new_order;
  ALTER TABLE public.order_items ENABLE TRIGGER trg_decrement_stock;
  ALTER TABLE public.orders ENABLE TRIGGER trg_order_status;
  IF NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=order_id_test AND o.user_id=buyer AND o.total=total_due
    AND o.shipping_fee=17.50 AND o.payment_status='pending' AND o.status='pending_payment'
    AND o.payment_reference IS NULL AND o.delivery_type='pickup' AND o.store_credit_applied=0) THEN
    RAISE EXCEPTION 'Pending order does not match reviewed checkout'; END IF;
  IF (SELECT count(*) FROM public.order_items WHERE order_id=order_id_test AND seller_id=seller AND product_id=product AND qty=1)<>1 THEN
    RAISE EXCEPTION 'Incorrect seller or duplicate order items'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments a WHERE a.order_id=order_id_test AND a.quote_id=q
    AND a.station_id=st AND a.accepted_offer_id=offer AND a.handling_fee=5 AND a.transport_fee=12.50 AND a.order_total=total_due) THEN
    RAISE EXCEPTION 'Immutable assignment missing or incorrect'; END IF;
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.pickup_order_assignments SET transport_fee=0 WHERE order_id=%L',order_id_test),'immutable');
  IF EXISTS(SELECT 1 FROM public.pickup_parcels WHERE order_id=order_id_test) THEN RAISE EXCEPTION 'Unpaid order created parcel'; END IF;
  PERFORM pg_temp.quote_actor(buyer);
  checkout:=public.pickup_review_quote_checkout(q);
  IF checkout->>'already_prepared'<>'true' OR checkout->>'order_id' IS DISTINCT FROM order_id_test::text THEN
    RAISE EXCEPTION 'Existing order recovery failed'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_cancel_transport_quote(%L)',q),'Quote is assigned to an order');
  PERFORM pg_temp.quote_expect_error('SELECT * FROM public.pickup_order_assignments','permission denied');
  RESET ROLE;
  IF (SELECT partner_payment_enabled FROM public.pickup_settings WHERE id=true) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Partner payment must remain disabled before release';
  END IF;
  PERFORM pg_temp.quote_actor(buyer);
  recovered:=public.pickup_payment_recovery(order_id_test);
  IF (recovered->>'request_reserved')::boolean IS DISTINCT FROM false OR recovered->>'payment_status' IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Unreserved recovery metadata incorrect'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_claim_payment_request(%L,%L,''MTN'',''0240000000'')',buyer,order_id_test),'permission denied');
  PERFORM pg_temp.quote_expect_error('SELECT * FROM public.pickup_payment_requests','permission denied');
  PERFORM pg_temp.quote_actor(outsider);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_payment_recovery(%L)',order_id_test),'Order unavailable');
  PERFORM pg_temp.quote_actor(NULL);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_payment_recovery(%L)',order_id_test),'permission denied');
  RESET ROLE;
  IF has_function_privilege('authenticated','public.pickup_claim_payment_request(uuid,uuid,text,text)','EXECUTE')
    OR has_function_privilege('anon','public.pickup_claim_payment_request(uuid,uuid,text,text)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.pickup_claim_payment_request(uuid,uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Payment reservation grants incorrect'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_claim_payment_request(%L,%L,''MTN'',''0240000000'')',buyer,order_id_test),'Partner payment is disabled');
  UPDATE public.pickup_settings SET partner_payment_enabled=true WHERE id=true;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_claim_payment_request(%L,%L,''MTN'',''0240000000'')',outsider,order_id_test),'Order unavailable');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_claim_payment_request(%L,%L,''INVALID'',''0240000000'')',buyer,order_id_test),'Invalid mobile money network');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_claim_payment_request(%L,%L,''MTN'',''abc'')',buyer,order_id_test),'Invalid Ghana mobile money number');
  IF EXISTS(SELECT 1 FROM public.pickup_payment_requests WHERE order_id=order_id_test) THEN RAISE EXCEPTION 'Rejected request reserved payment'; END IF;
  PERFORM pg_temp.quote_actor(buyer);
  checkout:=public.pickup_review_quote_checkout(q);
  IF (checkout->>'enabled')::boolean IS DISTINCT FROM true OR (checkout->>'already_prepared')::boolean IS DISTINCT FROM true
    OR checkout->>'order_id' IS DISTINCT FROM order_id_test::text THEN RAISE EXCEPTION 'Prepared order checkout review mismatch'; END IF;
  result:=public.pickup_transport_quote_workspace('customer',0);
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result->'quotes') x WHERE x->>'id'=q::text AND x->>'status'='ordered' AND x->>'order_id'=order_id_test::text) THEN
    RAISE EXCEPTION 'Ordered quote not projected'; END IF;
  RESET ROLE;
  EXECUTE 'SET LOCAL ROLE service_role';
  reservation:=public.pickup_begin_provider_payment(buyer,q,total_due,item_prices,'Test customer','0200000000','MTN','+233240000000');
  payment_ref:=reservation->>'reference';
  IF (reservation->>'should_submit')::boolean IS DISTINCT FROM true
    OR payment_ref IS NULL OR reservation->>'payer' IS DISTINCT FROM '0240000000'
    OR (reservation->>'amount')::numeric IS DISTINCT FROM total_due THEN RAISE EXCEPTION 'Initial payment claim incorrect'; END IF;
  recovered:=public.pickup_claim_payment_request(buyer,order_id_test,'TELECEL','0200000000');
  IF (recovered->>'should_submit')::boolean IS DISTINCT FROM false OR recovered->>'reference' IS DISTINCT FROM payment_ref
    OR recovered ? 'payer' OR recovered ? 'channel' THEN RAISE EXCEPTION 'Duplicate payment submission allowed'; END IF;
  initial_token:=(reservation->>'attempt_token')::uuid;
  IF initial_token IS NULL OR reservation->>'stage' IS DISTINCT FROM 'initial_in_flight' THEN RAISE EXCEPTION 'Initial attempt token missing'; END IF;
  recovered:=public.pickup_begin_provider_payment(buyer,q,total_due,item_prices,'Test customer','0200000000','AT','0200000000');
  IF (recovered->>'should_submit')::boolean IS DISTINCT FROM false OR recovered->>'stage' IS DISTINCT FROM 'review'
    OR recovered ? 'attempt_token' OR recovered ? 'reference' THEN RAISE EXCEPTION 'Duplicate initial provider submission allowed'; END IF;
  IF NOT public.pickup_is_partner_order(order_id_test) OR public.pickup_is_partner_order(gen_random_uuid()) THEN
    RAISE EXCEPTION 'Partner order detection incorrect'; END IF;
  otp_claim:=public.pickup_claim_provider_otp(buyer,order_id_test);
  IF (otp_claim->>'should_submit')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'OTP permitted before challenge'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_record_provider_result(%L,%L,''otp_required'')',order_id_test,gen_random_uuid()),'Provider attempt is no longer current');
  IF public.pickup_record_provider_result(order_id_test,initial_token,'otp_required') IS DISTINCT FROM 'otp_required' THEN RAISE EXCEPTION 'Challenge not recorded'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_record_provider_result(%L,%L,''prompt'')',order_id_test,initial_token),'Provider attempt is no longer current');
  RESET ROLE;
  PERFORM pg_temp.quote_actor(buyer);
  recovered:=public.pickup_provider_recovery(order_id_test);
  IF (recovered->>'otp_available')::boolean IS DISTINCT FROM true OR (recovered->>'otp_attempts_remaining')::integer IS DISTINCT FROM 3
    OR recovered ? 'payer' OR recovered ? 'reference' OR recovered ? 'attempt_token' THEN RAISE EXCEPTION 'Unsafe OTP recovery metadata'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_claim_provider_otp(%L,%L)',buyer,order_id_test),'permission denied');
  PERFORM pg_temp.quote_expect_error('SELECT * FROM public.pickup_payment_provider_state','permission denied');
  PERFORM pg_temp.quote_actor(outsider);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_provider_recovery(%L)',order_id_test),'Order unavailable');
  RESET ROLE;
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_claim_provider_otp(%L,%L)',outsider,order_id_test),'Order unavailable');
  stale_token:=initial_token;
  FOR attempt IN 1..3 LOOP
    otp_claim:=public.pickup_claim_provider_otp(buyer,order_id_test);
    otp_token:=(otp_claim->>'attempt_token')::uuid;
    IF (otp_claim->>'should_submit')::boolean IS DISTINCT FROM true OR otp_token IS NULL OR otp_token=stale_token
      OR otp_claim->>'reference' IS DISTINCT FROM payment_ref OR otp_claim->>'payer' IS DISTINCT FROM '0240000000'
      OR otp_claim->>'channel' IS DISTINCT FROM 'MTN' OR (otp_claim->>'amount')::numeric IS DISTINCT FROM total_due
      THEN RAISE EXCEPTION 'OTP claim changed reservation'; END IF;
    recovered:=public.pickup_claim_provider_otp(buyer,order_id_test);
    IF (recovered->>'should_submit')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'Concurrent OTP submission allowed'; END IF;
    PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_record_provider_result(%L,%L,''prompt'')',order_id_test,stale_token),'Provider attempt is no longer current');
    provider_stage:=public.pickup_record_provider_result(order_id_test,otp_token,'otp_required');
    IF provider_stage IS DISTINCT FROM (CASE WHEN attempt=3 THEN 'review' ELSE 'otp_required' END) THEN RAISE EXCEPTION 'OTP attempt limit failed'; END IF;
    stale_token:=otp_token;
  END LOOP;
  otp_claim:=public.pickup_claim_provider_otp(buyer,order_id_test);
  IF (otp_claim->>'should_submit')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'OTP limit bypass'; END IF;
  RESET ROLE;
  UPDATE public.pickup_settings SET partner_payment_enabled=false WHERE id=true;
  EXECUTE 'SET LOCAL ROLE service_role';
  recovered:=public.pickup_claim_payment_request(buyer,order_id_test,'MTN','0240000000');
  IF (recovered->>'should_submit')::boolean IS DISTINCT FROM false OR recovered->>'reference' IS DISTINCT FROM payment_ref THEN
    RAISE EXCEPTION 'Recovery lost when gate closed'; END IF;
  RESET ROLE;
  IF (SELECT count(*) FROM public.pickup_payment_requests WHERE order_id=order_id_test)<>1 THEN RAISE EXCEPTION 'Duplicate payment reservations'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.orders WHERE id=order_id_test AND payment_reference=payment_ref
    AND payment_status='pending' AND status='pending_payment' AND total=total_due) THEN
    RAISE EXCEPTION 'Payment reservation modified paid state or total'; END IF;
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.pickup_payment_requests SET amount=0 WHERE order_id=%L',order_id_test),'immutable');
  IF EXISTS(SELECT 1 FROM public.pickup_parcels WHERE order_id=order_id_test) THEN RAISE EXCEPTION 'Reservation created unpaid parcel'; END IF;
  PERFORM pg_temp.quote_actor(buyer);
  recovered:=public.pickup_payment_recovery(order_id_test);
  IF (recovered->>'request_reserved')::boolean IS DISTINCT FROM true OR recovered->>'payment_status' IS DISTINCT FROM 'pending'
    OR recovered ? 'payer' OR recovered ? 'channel' OR recovered ? 'reference' THEN RAISE EXCEPTION 'Customer recovery exposed private payment metadata'; END IF;
  RESET ROLE;
  PERFORM pg_temp.quote_actor(buyer);
  recovered:=public.pickup_customer_payment_workspace(order_id_test);
  IF (recovered->>'partner')::boolean IS DISTINCT FROM true OR (recovered->>'request_reserved')::boolean IS DISTINCT FROM true
    OR (recovered->>'otp_available')::boolean IS DISTINCT FROM false OR recovered ? 'payer' OR recovered ? 'reference' OR recovered ? 'attempt_token' THEN
    RAISE EXCEPTION 'Incorrect private recovery workspace'; END IF;
  checkout:=public.pickup_review_quote_checkout(q);
  IF (checkout->>'enabled')::boolean IS DISTINCT FROM false OR checkout->>'order_id' IS DISTINCT FROM order_id_test::text THEN
    RAISE EXCEPTION 'Closed payment gate hid existing order or advertised payment'; END IF;
  PERFORM pg_temp.quote_actor(outsider);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_customer_payment_workspace(%L)',order_id_test),'Order unavailable');
  RESET ROLE;
  INSERT INTO public.orders(user_id,total,item_count,status,payment_status,payment_method,delivery_type,shipping_fee)
    VALUES(buyer,25,1,'pending_payment','pending','online','pickup',0) RETURNING id INTO ordinary_id;
  PERFORM pg_temp.quote_actor(buyer);
  IF public.pickup_customer_payment_workspace(ordinary_id) IS DISTINCT FROM '{"partner":false}'::jsonb THEN
    RAISE EXCEPTION 'Ordinary pickup payment workspace changed'; END IF;
  RESET ROLE;
  IF (SELECT to_jsonb(pr) FROM public.products pr WHERE pr.id=product) IS DISTINCT FROM snapshot THEN RAISE EXCEPTION 'Fixture changed product'; END IF;
  RAISE NOTICE 'PASS: customer payment workspace, ordered quote recovery, full payment gate, provider attempt protections and ordinary pickup isolation';
END $$;
ROLLBACK;
