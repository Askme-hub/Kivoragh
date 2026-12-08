-- Run after 0060. Uses one existing approved in-stock non-food product read-only.
-- Creates one synthetic pending order and immutable assignment inside rollback.
-- No provider requests. Simulated verified-payment calls exercise the DB finalizer only.
-- Named INSERT side-effect triggers are isolated for initial fixture creation.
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
  st uuid; l uuid; p uuid; offer uuid; next_offer uuid; q uuid; q2 uuid; q3 uuid; cart jsonb; snapshot jsonb; options jsonb; result jsonb; row_data jsonb; checkout jsonb; prepared jsonb; retry_result jsonb; item_prices jsonb; bad_items jsonb; order_id_test uuid; total_due numeric; reservation jsonb; recovered jsonb; payment_ref text; parcel_id_test uuid; payment_outcome text; ordinary_id uuid; ordinary_ref text; agent uuid:=gen_random_uuid(); inv jsonb; code_data jsonb; barcode_test text; reply jsonb; escrow_before numeric; escrow_after numeric; seller_net_test numeric; commission_before numeric; commission_after numeric; escrow_tx_before bigint; escrow_tx_after bigint; second_quote uuid; second_order uuid; second_parcel uuid; second_reservation jsonb; second_review jsonb; issue_id uuid; release_amount numeric; balance_before numeric; earned_before numeric; release_due timestamptz; ordinary_item uuid; ordinary_net numeric; ordinary_balance numeric; station_wallet jsonb; station_release text; withdrawal_one uuid; withdrawal_two uuid; request_one uuid:=gen_random_uuid(); request_two uuid:=gen_random_uuid(); withdrawal_workspace jsonb; transport_workspace jsonb; transport_ref text; seller_balance_snapshot jsonb;
  d jsonb:='{"business_name":"Rollback Quote Test","contact_phone":"0200000000","region":"Ashanti","district":"Kumasi","town":"Adum","physical_address":"Test address","opening_hours":{"mon":"08:00-18:00"},"operating_days":["mon"],"collection_services":["parcel_collection"],"max_parcel_capacity":1}';
BEGIN
  SELECT user_id INTO adm FROM public.user_roles WHERE role='admin' LIMIT 1;
  SELECT pr.id,pr.seller_id INTO product,seller
    FROM public.products pr JOIN public.seller_profiles sp ON sp.user_id=pr.seller_id
    JOIN public.storefront_product_prices v ON v.id=pr.id
    WHERE pr.approval_status='approved' AND pr.stock>=1
      AND v.price_status IN ('regular','promotion') AND v.price IS NOT NULL AND v.price>0 AND v.price=round(v.price,2) AND sp.status='approved'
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
  EXECUTE 'SET LOCAL ROLE service_role';
  reservation:=public.pickup_claim_payment_request(buyer,order_id_test,'MTN','+233240000000');
  payment_ref:=reservation->>'reference';
  IF (reservation->>'should_submit')::boolean IS DISTINCT FROM true
    OR payment_ref IS NULL OR reservation->>'payer' IS DISTINCT FROM '0240000000'
    OR (reservation->>'amount')::numeric IS DISTINCT FROM total_due THEN RAISE EXCEPTION 'Initial payment claim incorrect'; END IF;
  recovered:=public.pickup_claim_payment_request(buyer,order_id_test,'TELECEL','0200000000');
  IF (recovered->>'should_submit')::boolean IS DISTINCT FROM false OR recovered->>'reference' IS DISTINCT FROM payment_ref
    OR recovered ? 'payer' OR recovered ? 'channel' THEN RAISE EXCEPTION 'Duplicate payment submission allowed'; END IF;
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
  -- Verify current service-only finalizer permissions.
  IF has_function_privilege('authenticated','public.finalize_verified_order_payment(uuid,text,numeric)','EXECUTE')
    OR has_function_privilege('anon','public.finalize_verified_order_payment(uuid,text,numeric)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.finalize_verified_order_payment(uuid,text,numeric)','EXECUTE') THEN
    RAISE EXCEPTION 'Finalizer permissions incorrect'; END IF;
  PERFORM pg_temp.quote_actor(buyer);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.finalize_verified_order_payment(%L,%L,%L)',order_id_test,payment_ref,total_due),'permission denied');
  RESET ROLE;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.finalize_verified_order_payment(%L,%L,%L)',order_id_test,'wrong-reference',total_due),'Payment reference mismatch');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.finalize_verified_order_payment(%L,%L,%L)',order_id_test,payment_ref,total_due+1),'Payment amount mismatch');
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.orders SET total=total+1 WHERE id=%L',order_id_test),'Partner order assignment and amounts are locked');
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.order_items SET qty=qty+1 WHERE order_id=%L',order_id_test),'Assigned pickup order item financial fields are locked');
  PERFORM pg_temp.quote_expect_error(format('DELETE FROM public.order_items WHERE order_id=%L',order_id_test),'Assigned pickup order items are locked');

  -- Use nested rollback to test late verified payment against a cancelled
  -- fixture, without retaining its stock restoration or notifications.
  BEGIN
    UPDATE public.orders SET status='cancelled',cancelled_at=now(),cancelled_by='buyer' WHERE id=order_id_test;
    payment_outcome:=public.finalize_verified_order_payment(order_id_test,payment_ref,total_due);
    IF payment_outcome IS DISTINCT FROM 'review' OR NOT EXISTS(
      SELECT 1 FROM public.orders WHERE id=order_id_test AND status='cancelled' AND payment_status='paid' AND refund_status='pending'
    ) OR EXISTS(SELECT 1 FROM public.pickup_parcels WHERE order_id=order_id_test) THEN
      RAISE EXCEPTION 'Late payment did not enter refund review';
    END IF;
    RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='Rollback late-payment fixture';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
  END;

  -- A verified payment received after collection becomes unavailable must
  -- be recorded as paid/refund pending, not create an unusable parcel.
  BEGIN
    UPDATE public.pickup_settings SET collection_verification_enabled=false WHERE id=true;
    payment_outcome:=public.finalize_verified_order_payment(order_id_test,payment_ref,total_due);
    IF payment_outcome IS DISTINCT FROM 'review' OR NOT EXISTS(
      SELECT 1 FROM public.orders WHERE id=order_id_test AND status='cancelled' AND payment_status='paid'
        AND refund_status='pending' AND amount_paid=total_due
    ) OR EXISTS(SELECT 1 FROM public.pickup_parcels WHERE order_id=order_id_test) THEN
      RAISE EXCEPTION 'Unavailable pickup did not enter refund review';
    END IF;
    RAISE EXCEPTION USING ERRCODE='PZ002',MESSAGE='Rollback unavailable-pickup fixture';
  EXCEPTION WHEN SQLSTATE 'PZ002' THEN NULL;
  END;

  -- Payment gate was closed after reservation. Verified in-flight payments
  -- must still reconcile, not create another request.
  EXECUTE 'SET LOCAL ROLE service_role';
  payment_outcome:=public.finalize_verified_order_payment(order_id_test,payment_ref,total_due);
  IF payment_outcome IS DISTINCT FROM 'finalized' THEN RAISE EXCEPTION 'Verified partner payment failed: %',payment_outcome; END IF;
  IF public.finalize_verified_order_payment(order_id_test,payment_ref,total_due) IS DISTINCT FROM 'already_paid' THEN
    RAISE EXCEPTION 'Payment finalizer retry failed'; END IF;
  RESET ROLE;
  SELECT id INTO parcel_id_test FROM public.pickup_parcels WHERE order_id=order_id_test AND seller_id=seller;
  IF parcel_id_test IS NULL OR (SELECT count(*) FROM public.pickup_parcels WHERE order_id=order_id_test)<>1
    OR NOT EXISTS(SELECT 1 FROM public.pickup_parcels WHERE id=parcel_id_test AND station_id=st AND partnership_id=p
      AND accepted_offer_id=offer AND parcel_size='medium' AND handling_fee=5 AND status='prepared') THEN
    RAISE EXCEPTION 'Missing or duplicate assigned parcel'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.orders WHERE id=order_id_test AND status='placed' AND payment_status='paid'
     AND amount_paid=total_due AND payment_reference=payment_ref) THEN RAISE EXCEPTION 'Verified order state mismatch'; END IF;
  -- Even the trusted server and administrators must not bypass the parcel flow.
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.orders SET status=''delivered'' WHERE id=%L',order_id_test),'Use the pickup parcel workflow');
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.order_items SET fulfillment_status=''delivered'' WHERE order_id=%L',order_id_test),'Use the pickup parcel workflow');
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.order_items SET fulfillment_status=''shipped'' WHERE order_id=%L',order_id_test),'Use the pickup parcel workflow');
  IF EXISTS(SELECT 1 FROM public.order_items WHERE order_id=order_id_test AND seller_net IS NOT NULL) THEN
    RAISE EXCEPTION 'Uncollected parcel generated seller earnings'; END IF;
  PERFORM pg_temp.quote_actor(seller);
  IF public.pickup_dispatch_parcel(parcel_id_test) IS DISTINCT FROM 'dispatched' THEN RAISE EXCEPTION 'Paid parcel dispatch failed'; END IF;
  PERFORM pg_temp.quote_actor(buyer);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.buyer_cancel_order(%L)',order_id_test),'Dispatched pickup parcels require return or dispute review');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.confirm_order_received(%L)',order_id_test),'No delivered items to confirm');
  RESET ROLE;

  IF EXISTS(SELECT 1 FROM public.pickup_station_earnings WHERE order_id=order_id_test) THEN RAISE EXCEPTION 'Uncollected parcel accrued station fee'; END IF;
  -- Complete the paid parcel through actual operator and customer RPCs.
  PERFORM pg_temp.quote_actor(own);
  inv:=public.pickup_create_member_invite(st,'Rollback collection agent','collection_agent');
  PERFORM pg_temp.quote_actor(agent);
  PERFORM public.pickup_accept_invite(inv->>'invitation_token');
  PERFORM pg_temp.quote_actor(own);
  PERFORM public.pickup_manage_member((inv->>'member_id')::uuid,'approve');
  RESET ROLE;
  SELECT barcode INTO barcode_test FROM public.pickup_parcels WHERE id=parcel_id_test;
  SELECT coalesce((SELECT escrow FROM public.seller_wallets WHERE user_id=seller),0),
    coalesce((SELECT commission_paid FROM public.seller_wallets WHERE user_id=seller),0)
    INTO escrow_before,commission_before;
  SELECT count(*) INTO escrow_tx_before FROM public.transactions WHERE seller_id=seller AND order_id=order_id_test AND type='escrow';
  PERFORM pg_temp.quote_actor(agent);
  PERFORM public.pickup_receive_parcel(st,barcode_test);
  PERFORM pg_temp.quote_actor(buyer);
  code_data:=public.pickup_issue_collection_code(parcel_id_test);
  PERFORM pg_temp.quote_actor(agent);
  reply:=public.pickup_confirm_collection(st,barcode_test,
    CASE WHEN left(code_data->>'code',1)='0' THEN '1' ELSE '0' END||substr(code_data->>'code',2));
  IF reply->>'reason' IS DISTINCT FROM 'invalid_code' THEN RAISE EXCEPTION 'Wrong collection code accepted'; END IF;
  RESET ROLE;
  IF EXISTS(SELECT 1 FROM public.order_items WHERE order_id=order_id_test AND (seller_net IS NOT NULL OR fulfillment_status='delivered'))
    OR EXISTS(SELECT 1 FROM public.pickup_collection_proofs WHERE parcel_id=parcel_id_test) THEN RAISE EXCEPTION 'Invalid code posted earnings'; END IF;
  PERFORM pg_temp.quote_actor(agent);
  reply:=public.pickup_confirm_collection(st,barcode_test,code_data->>'code');
  IF reply->>'ok' IS DISTINCT FROM 'true' OR reply->>'status' IS DISTINCT FROM 'collected' THEN RAISE EXCEPTION 'Verified collection failed'; END IF;
  reply:=public.pickup_confirm_collection(st,barcode_test,code_data->>'code');
  IF reply->>'reason' IS DISTINCT FROM 'already_collected' THEN RAISE EXCEPTION 'Handover replay accepted'; END IF;
  RESET ROLE;
  IF NOT EXISTS(SELECT 1 FROM public.orders WHERE id=order_id_test AND status='delivered' AND payment_status='paid' AND amount_paid=total_due)
    OR NOT EXISTS(SELECT 1 FROM public.order_items WHERE order_id=order_id_test AND fulfillment_status='delivered'
      AND seller_net IS NOT NULL AND escrow_released=false AND escrow_release_at>=now()+interval '47 hours')
    THEN RAISE EXCEPTION 'Order completion or seller escrow missing'; END IF;
  SELECT sum(seller_net) INTO seller_net_test FROM public.order_items WHERE order_id=order_id_test;
  SELECT escrow,commission_paid INTO escrow_after,commission_after FROM public.seller_wallets WHERE user_id=seller;
  SELECT count(*) INTO escrow_tx_after FROM public.transactions WHERE seller_id=seller AND order_id=order_id_test AND type='escrow';
  IF escrow_after-escrow_before IS DISTINCT FROM seller_net_test OR escrow_tx_after-escrow_tx_before<>1
    OR commission_after-commission_before IS DISTINCT FROM (total_due-17.50-seller_net_test)
    THEN RAISE EXCEPTION 'Duplicate or incorrect escrow posting'; END IF;
  IF (SELECT count(*) FROM public.pickup_collection_proofs WHERE parcel_id=parcel_id_test)<>1 THEN RAISE EXCEPTION 'Duplicate handover proof'; END IF;
  -- No direct financial field update after handover.
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.order_items SET escrow_released=true WHERE order_id=%L',order_id_test),'Assigned pickup order item financial fields are locked');
  IF (SELECT station_earnings_release_enabled FROM public.pickup_settings WHERE id=true) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Station release must remain disabled'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_station_earnings WHERE order_id=order_id_test AND parcel_id=parcel_id_test AND station_id=st AND amount=5)
    OR (SELECT count(*) FROM public.pickup_station_earnings WHERE order_id=order_id_test)<>1 THEN RAISE EXCEPTION 'Station accrual did not match agreed handling fee'; END IF;
  PERFORM pg_temp.quote_actor(own);
  station_wallet:=public.pickup_station_wallet_workspace(st,0);
  IF (station_wallet->>'held_balance')::numeric IS DISTINCT FROM 5::numeric
    OR (station_wallet->>'released_balance')::numeric IS DISTINCT FROM 0::numeric
    OR (station_wallet->>'withdrawals_enabled')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'Station held wallet mismatch'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_release_station_earning(%L)',order_id_test),'Admin access required');
  PERFORM pg_temp.quote_expect_error('SELECT * FROM public.pickup_station_earnings','permission denied');
  PERFORM pg_temp.quote_actor(agent);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_station_wallet_workspace(%L,0)',st),'Station wallet unavailable');
  PERFORM pg_temp.quote_actor(seller);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_station_wallet_workspace(%L,0)',st),'Station wallet unavailable');
  PERFORM pg_temp.quote_actor(buyer);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_station_wallet_workspace(%L,0)',st),'Station wallet unavailable');
  PERFORM pg_temp.quote_actor(adm);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_release_station_earning(%L)',order_id_test),'Station earnings release is disabled');
  RESET ROLE;
  UPDATE public.pickup_settings SET station_earnings_release_enabled=true WHERE id=true;
  PERFORM pg_temp.quote_actor(adm);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_release_station_earning(%L)',order_id_test),'Station earning is not eligible');
  RESET ROLE;
  IF seller_net_test IS NULL OR seller_net_test<=0 THEN RAISE EXCEPTION 'Test requires a positive seller net amount'; END IF;
  IF (SELECT partner_seller_release_enabled FROM public.pickup_settings WHERE id=true) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Partner seller release must remain disabled before release'; END IF;
  SELECT balance,total_earned INTO balance_before,earned_before FROM public.seller_wallets WHERE user_id=seller;
  SELECT escrow_release_at INTO release_due FROM public.order_items WHERE order_id=order_id_test;
  PERFORM pg_temp.quote_actor(buyer);
  PERFORM public.confirm_order_received(order_id_test);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.release_seller_escrow_internal(%L,%L)',seller,order_id_test),'permission denied');
  PERFORM pg_temp.quote_expect_error('SELECT * FROM public.pickup_seller_escrow_releases','permission denied');
  RESET ROLE;
  IF (SELECT escrow_release_at FROM public.order_items WHERE order_id=order_id_test) IS DISTINCT FROM release_due THEN
    RAISE EXCEPTION 'Customer confirmation shortened pickup escrow hold'; END IF;
  IF public.release_seller_escrow_internal(seller,order_id_test) IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'Disabled release gate bypass'; END IF;
  UPDATE public.pickup_settings SET partner_seller_release_enabled=true WHERE id=true;
  IF public.release_seller_escrow_internal(seller,order_id_test) IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'Early escrow release'; END IF;
  -- Age only the synthetic order's due timestamp, under transactional locks.
  -- Its immutable collection timestamp must independently prevent release.
  LOCK TABLE public.pickup_collection_proofs IN SHARE ROW EXCLUSIVE MODE;
  ALTER TABLE public.order_items DISABLE TRIGGER ab_pickup_guard_assigned_item;
  UPDATE public.order_items SET escrow_release_at=now()-interval '1 hour' WHERE order_id=order_id_test;
  ALTER TABLE public.order_items ENABLE TRIGGER ab_pickup_guard_assigned_item;
  IF public.release_seller_escrow_internal(seller,order_id_test) IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'Collection-based hold bypass'; END IF;
  -- Simulate 49 elapsed hours only for the temporary proof. Restore the
  -- named immutability trigger before exercising the real release path.
  ALTER TABLE public.pickup_collection_proofs DISABLE TRIGGER pickup_collection_proof_immutable;
  UPDATE public.pickup_collection_proofs SET collected_at=now()-interval '49 hours' WHERE parcel_id=parcel_id_test;
  ALTER TABLE public.pickup_collection_proofs ENABLE TRIGGER pickup_collection_proof_immutable;
  -- Age the corresponding station accrual only in this rollback fixture.
  LOCK TABLE public.pickup_station_earnings IN SHARE ROW EXCLUSIVE MODE;
  ALTER TABLE public.pickup_station_earnings DISABLE TRIGGER pickup_station_earning_immutable;
  UPDATE public.pickup_station_earnings SET earned_at=(SELECT collected_at FROM public.pickup_collection_proofs WHERE parcel_id=parcel_id_test)
    WHERE order_id=order_id_test;
  ALTER TABLE public.pickup_station_earnings ENABLE TRIGGER pickup_station_earning_immutable;
  UPDATE public.pickup_settings SET partner_seller_release_enabled=false WHERE id=true;
  IF public.release_seller_escrow_internal(seller,order_id_test) IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'Mature release ignored gate'; END IF;
  UPDATE public.pickup_settings SET partner_seller_release_enabled=true WHERE id=true;
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.order_items SET escrow_released=true WHERE order_id=%L',order_id_test),'Assigned pickup order item financial fields are locked');
  INSERT INTO public.order_issues(order_id,user_id,kind,description,status)
    VALUES(order_id_test,buyer,'return','Temporary rollback dispute test','open') RETURNING id INTO issue_id;
  IF public.release_seller_escrow_internal(seller,order_id_test) IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'Open dispute did not block release'; END IF;
  PERFORM pg_temp.quote_actor(adm);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_release_station_earning(%L)',order_id_test),'Station earning is not eligible');
  RESET ROLE;
  DELETE FROM public.order_issues WHERE id=issue_id;
  -- The actual release is service-only, and all accounting is transactional.
  EXECUTE 'SET LOCAL ROLE service_role';
  release_amount:=public.release_seller_escrow_internal(seller,order_id_test);
  IF release_amount IS DISTINCT FROM seller_net_test THEN RAISE EXCEPTION 'Mature escrow release amount mismatch'; END IF;
  IF public.release_seller_escrow_internal(seller,order_id_test) IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'Escrow release replay credited twice'; END IF;
  RESET ROLE;
  IF (SELECT count(*) FROM public.pickup_seller_escrow_releases WHERE order_id=order_id_test AND seller_id=seller AND amount=seller_net_test)<>1
    OR (SELECT count(*) FROM public.transactions WHERE order_id=order_id_test AND seller_id=seller AND type='earning' AND amount=seller_net_test)<>1
    OR NOT EXISTS(SELECT 1 FROM public.order_items WHERE order_id=order_id_test AND escrow_released=true)
    OR NOT EXISTS(SELECT 1 FROM public.seller_wallets WHERE user_id=seller AND escrow=escrow_before
      AND balance=balance_before+seller_net_test AND total_earned=coalesce(earned_before,0)+seller_net_test)
    THEN RAISE EXCEPTION 'Seller escrow accounting mismatch'; END IF;
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.pickup_seller_escrow_releases SET amount=amount+1 WHERE order_id=%L',order_id_test),'immutable');
  UPDATE public.pickup_settings SET partner_seller_release_enabled=false WHERE id=true;
  PERFORM pg_temp.quote_actor(adm);
  station_release:=public.pickup_admin_release_station_earning(order_id_test);
  IF station_release IS DISTINCT FROM 'released' OR public.pickup_admin_release_station_earning(order_id_test) IS DISTINCT FROM 'already_released'
    THEN RAISE EXCEPTION 'Station release replay failed'; END IF;
  PERFORM pg_temp.quote_actor(own);
  station_wallet:=public.pickup_station_wallet_workspace(st,0);
  IF (station_wallet->>'held_balance')::numeric IS DISTINCT FROM 0::numeric
    OR (station_wallet->>'released_balance')::numeric IS DISTINCT FROM 5::numeric
    OR (station_wallet->>'total_earned')::numeric IS DISTINCT FROM 5::numeric
    OR (station_wallet->>'count')::integer IS DISTINCT FROM 1
    OR station_wallet->'earnings'->0->>'status' IS DISTINCT FROM 'released'
    OR station_wallet->'earnings'->0 ? 'customer_id' OR station_wallet->'earnings'->0 ? 'seller_id'
    THEN RAISE EXCEPTION 'Released station balance or projection mismatch'; END IF;
  RESET ROLE;
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.pickup_station_earnings SET amount=amount+1 WHERE order_id=%L',order_id_test),'immutable');
  PERFORM pg_temp.quote_expect_error(format('DELETE FROM public.pickup_station_earning_releases WHERE order_id=%L',order_id_test),'immutable');
  UPDATE public.pickup_settings SET station_earnings_release_enabled=false WHERE id=true;
  -- Station fees of 5 are released; exercise manual withdrawals with no external transfer.
  IF (SELECT station_withdrawals_enabled FROM public.pickup_settings WHERE id=true) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Station withdrawals must remain disabled'; END IF;
  PERFORM pg_temp.quote_actor(own);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_request_station_withdrawal(%L,%L,3,''MTN'',''Test Owner'',''0240000000'')',st,request_one),'Station withdrawals are disabled');
  RESET ROLE;
  UPDATE public.pickup_settings SET station_withdrawals_enabled=true WHERE id=true;
  PERFORM pg_temp.quote_actor(agent);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_request_station_withdrawal(%L,%L,3,''MTN'',''Test Owner'',''0240000000'')',st,request_one),'Station wallet unavailable');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_station_withdrawal_workspace(%L,0)',st),'Station wallet unavailable');
  PERFORM pg_temp.quote_actor(own);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_request_station_withdrawal(%L,%L,6,''MTN'',''Test Owner'',''0240000000'')',st,request_one),'Insufficient available station balance');
  withdrawal_one:=public.pickup_request_station_withdrawal(st,request_one,3,'MTN','Test Owner','+233240000000');
  IF public.pickup_request_station_withdrawal(st,request_one,3,'MTN','Test Owner','0240000000') IS DISTINCT FROM withdrawal_one THEN RAISE EXCEPTION 'Withdrawal retry duplicated request'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_request_station_withdrawal(%L,%L,2,''MTN'',''Test Owner'',''0240000000'')',st,request_one),'Withdrawal request details changed');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_request_station_withdrawal(%L,%L,1,''MTN'',''Test Owner'',''0240000000'')',st,request_two),'An existing withdrawal requires resolution');
  withdrawal_workspace:=public.pickup_station_withdrawal_workspace(st,0);
  IF (withdrawal_workspace->>'available_balance')::numeric IS DISTINCT FROM 2::numeric
    OR (withdrawal_workspace->>'reserved_balance')::numeric IS DISTINCT FROM 3::numeric
    OR withdrawal_workspace->'withdrawals'->0->>'account_number' IS DISTINCT FROM '******0000'
    THEN RAISE EXCEPTION 'Withdrawal reservation or masking mismatch'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_decide_station_withdrawal(%L,''approved'',''Test review'',NULL)',withdrawal_one),'Admin access required');
  PERFORM pg_temp.quote_expect_error('SELECT * FROM public.pickup_station_withdrawals','permission denied');
  PERFORM pg_temp.quote_actor(adm);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_decide_station_withdrawal(%L,''paid'',''Test review'',''TEST-PAID'')',withdrawal_one),'Invalid withdrawal transition');
  IF public.pickup_admin_decide_station_withdrawal(withdrawal_one,'approved','Fixture approved') IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Approval failed'; END IF;
  IF public.pickup_admin_decide_station_withdrawal(withdrawal_one,'rejected','Fixture cancelled before transfer') IS DISTINCT FROM 'rejected'
    OR public.pickup_admin_decide_station_withdrawal(withdrawal_one,'rejected','Fixture cancelled before transfer') IS DISTINCT FROM 'already_rejected'
    THEN RAISE EXCEPTION 'Rejection retry failed'; END IF;
  RESET ROLE;
  IF (public.pickup_station_withdrawal_totals(st)->>'available_balance')::numeric IS DISTINCT FROM 5::numeric THEN RAISE EXCEPTION 'Rejection did not restore funds exactly once'; END IF;
  PERFORM pg_temp.quote_actor(own);
  withdrawal_two:=public.pickup_request_station_withdrawal(st,request_two,4,'TELECEL','Test Owner','0200000000');
  PERFORM pg_temp.quote_actor(adm);
  IF public.pickup_admin_decide_station_withdrawal(withdrawal_two,'approved','Fixture approved') IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Second approval failed'; END IF;
  RESET ROLE;
  INSERT INTO public.order_issues(order_id,user_id,kind,description,status)
    VALUES(order_id_test,buyer,'return','Temporary post-release dispute','open') RETURNING id INTO issue_id;
  PERFORM pg_temp.quote_actor(adm);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_decide_station_withdrawal(%L,''processing'',''Fixture transfer'',NULL)',withdrawal_two),'Station balance requires dispute review');
  RESET ROLE;
  DELETE FROM public.order_issues WHERE id=issue_id;
  PERFORM pg_temp.quote_actor(adm);
  IF public.pickup_admin_decide_station_withdrawal(withdrawal_two,'processing','Fixture transfer authorization') IS DISTINCT FROM 'processing'
    OR public.pickup_admin_decide_station_withdrawal(withdrawal_two,'processing','Fixture transfer authorization') IS DISTINCT FROM 'already_processing'
    THEN RAISE EXCEPTION 'Transfer claim replay failed'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_decide_station_withdrawal(%L,''rejected'',''Fixture rejection'',NULL)',withdrawal_two),'Invalid withdrawal transition');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_decide_station_withdrawal(%L,''paid'',''Fixture paid'',NULL)',withdrawal_two),'Enter the verified external payout reference');
  RESET ROLE;
  UPDATE public.pickup_settings SET station_withdrawals_enabled=false WHERE id=true;
  PERFORM pg_temp.quote_actor(adm);
  IF public.pickup_admin_decide_station_withdrawal(withdrawal_two,'paid','Simulated external payment verified','TEST-'||withdrawal_two::text) IS DISTINCT FROM 'paid'
    OR public.pickup_admin_decide_station_withdrawal(withdrawal_two,'paid','Simulated external payment verified','TEST-'||withdrawal_two::text) IS DISTINCT FROM 'already_paid'
    THEN RAISE EXCEPTION 'Paid reconciliation retry failed'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_decide_station_withdrawal(%L,''paid'',''Fixture retry'',''WRONG-REF'')',withdrawal_two),'Payout reference mismatch');
  RESET ROLE;
  withdrawal_workspace:=public.pickup_station_withdrawal_totals(st);
  IF (withdrawal_workspace->>'available_balance')::numeric IS DISTINCT FROM 1::numeric
    OR (withdrawal_workspace->>'reserved_balance')::numeric IS DISTINCT FROM 0::numeric
    OR (withdrawal_workspace->>'paid_total')::numeric IS DISTINCT FROM 4::numeric
    OR (SELECT count(*) FROM public.pickup_station_withdrawal_events WHERE withdrawal_id=withdrawal_two)<>4
    THEN RAISE EXCEPTION 'Final withdrawal accounting mismatch'; END IF;
  -- Station payout has been simulated already; verify cross-ledger reference
  -- uniqueness and that transport settlement never mutates seller wallets.
  SELECT to_jsonb(w) INTO seller_balance_snapshot FROM public.seller_wallets w WHERE user_id=seller;
  IF (SELECT transport_settlement_enabled FROM public.pickup_settings WHERE id=true) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Transport gate must remain disabled'; END IF;
  PERFORM pg_temp.quote_actor(seller);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_submit_transport_claim(%L,12.50,''TEST-RECEIPT'',''Paid carrier evidence'',''MTN'',''Test Seller'',''0240000000'')',order_id_test),'Transport settlement is disabled');
  RESET ROLE;
  UPDATE public.pickup_settings SET transport_settlement_enabled=true WHERE id=true;
  PERFORM pg_temp.quote_actor(buyer);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_submit_transport_claim(%L,12.50,''TEST-RECEIPT'',''Paid carrier evidence'',''MTN'',''Test Seller'',''0240000000'')',order_id_test),'Transport order unavailable');
  PERFORM pg_temp.quote_actor(agent);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_transport_settlement_workspace(%L,0)',st),'Seller access required');
  RESET ROLE;
  -- Mismatching carrier cost is recorded but cannot be approved. Roll back
  -- that synthetic claim to exercise the exact-cost path for the same order.
  BEGIN
    PERFORM pg_temp.quote_actor(seller);
    IF public.pickup_submit_transport_claim(order_id_test,10,'VARIANCE-RECEIPT','Paid carrier evidence','MTN','Test Seller','0240000000') IS DISTINCT FROM 'submitted' THEN RAISE EXCEPTION 'Variance claim missing'; END IF;
    PERFORM pg_temp.quote_actor(adm);
    PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_decide_transport_claim(%L,''approved'',''Verified carrier receipt'',NULL)',order_id_test),'Transport variance requires separate reconciliation');
    RESET ROLE;
    RAISE EXCEPTION USING ERRCODE='PZ060',MESSAGE='Rollback variance fixture';
  EXCEPTION WHEN SQLSTATE 'PZ060' THEN NULL;
  END;
  PERFORM pg_temp.quote_actor(seller);
  IF public.pickup_submit_transport_claim(order_id_test,12.50,'TEST-RECEIPT','Paid carrier evidence','MTN','Test Seller','+233240000000') IS DISTINCT FROM 'submitted'
    OR public.pickup_submit_transport_claim(order_id_test,12.50,'test-receipt','Paid carrier evidence','MTN','Test Seller','0240000000') IS DISTINCT FROM 'already_submitted'
    THEN RAISE EXCEPTION 'Transport claim replay failed'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_submit_transport_claim(%L,13,''TEST-RECEIPT'',''Paid carrier evidence'',''MTN'',''Test Seller'',''0240000000'')',order_id_test),'Transport claim details are locked');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_decide_transport_claim(%L,''approved'',''Verified carrier receipt'',NULL)',order_id_test),'Admin access required');
  PERFORM pg_temp.quote_expect_error('SELECT * FROM public.pickup_transport_claims','permission denied');
  transport_workspace:=public.pickup_transport_settlement_workspace(NULL,0);
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(transport_workspace->'orders') x WHERE x->>'order_id'=order_id_test::text
    AND x->>'account_number'='******0000' AND (x->>'quoted_amount')::numeric=12.50 AND x->>'status'='pending'
    AND NOT (x ? 'customer_id')) THEN RAISE EXCEPTION 'Transport claim projection mismatch'; END IF;
  RESET ROLE;
  -- Existing fixture aged collection to 49 hours. Exercise dispute blocking
  -- after approval, followed by single transfer authorization and reconciliation.
  PERFORM pg_temp.quote_actor(adm);
  IF public.pickup_admin_decide_transport_claim(order_id_test,'approved','Independently verified carrier receipt') IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Transport approval failed'; END IF;
  RESET ROLE;
  INSERT INTO public.order_issues(order_id,user_id,kind,description,status)
    VALUES(order_id_test,buyer,'return','Temporary transport dispute','open') RETURNING id INTO issue_id;
  PERFORM pg_temp.quote_actor(adm);
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_decide_transport_claim(%L,''processing'',''Verified carrier receipt'',NULL)',order_id_test),'Transport claim is not eligible');
  RESET ROLE;
  DELETE FROM public.order_issues WHERE id=issue_id;
  PERFORM pg_temp.quote_actor(adm);
  IF public.pickup_admin_decide_transport_claim(order_id_test,'processing','Authorize one manual reimbursement') IS DISTINCT FROM 'processing'
    OR public.pickup_admin_decide_transport_claim(order_id_test,'processing','Authorize one manual reimbursement') IS DISTINCT FROM 'already_processing'
    THEN RAISE EXCEPTION 'Transport transfer replay failed'; END IF;
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_decide_transport_claim(%L,''rejected'',''Cannot reject transfer'',NULL)',order_id_test),'Invalid transport transition');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_admin_decide_transport_claim(%L,''paid'',''Verified payout receipt'',%L)',order_id_test,'TEST-'||withdrawal_two::text),'duplicate key value');
  RESET ROLE;
  UPDATE public.pickup_settings SET transport_settlement_enabled=false WHERE id=true;
  transport_ref:='TRANSPORT-'||order_id_test::text;
  PERFORM pg_temp.quote_actor(adm);
  IF public.pickup_admin_decide_transport_claim(order_id_test,'paid','Verified external reimbursement',transport_ref) IS DISTINCT FROM 'paid'
    OR public.pickup_admin_decide_transport_claim(order_id_test,'paid','Verified external reimbursement',transport_ref) IS DISTINCT FROM 'already_paid'
    THEN RAISE EXCEPTION 'Transport payout recovery failed'; END IF;
  RESET ROLE;
  IF (SELECT count(*) FROM public.pickup_transport_claim_events WHERE order_id=order_id_test)<>3
    OR NOT EXISTS(SELECT 1 FROM public.pickup_manual_payout_references WHERE source='transport_reimbursement' AND source_id=order_id_test AND reference=upper(transport_ref))
    OR (SELECT to_jsonb(w) FROM public.seller_wallets w WHERE user_id=seller) IS DISTINCT FROM seller_balance_snapshot
    OR (public.pickup_station_withdrawal_totals(st)->>'available_balance')::numeric IS DISTINCT FROM 1::numeric
    THEN RAISE EXCEPTION 'Transport payout changed unrelated wallets or duplicated accounting'; END IF;
  PERFORM pg_temp.quote_expect_error(format('UPDATE public.pickup_transport_claims SET actual_amount=1 WHERE order_id=%L',order_id_test),'immutable');
  -- A second quote uses a distinct cart quantity if stock permits; instead of
  -- changing stock or relying on another real product, construct a temporary
  -- quote directly from the accepted snapshot. This tests capacity, not quote creation.
  INSERT INTO public.pickup_transport_quotes(customer_id,seller_id,station_id,partnership_id,accepted_offer_id,items,status,
    request_expires_at,parcel_size,handling_fee,transport_fee,carrier_name,carrier_reference,quoted_at,quote_expires_at)
  SELECT customer_id,seller_id,station_id,partnership_id,accepted_offer_id,items,'quoted',
    clock_timestamp()+interval '24 hours',parcel_size,handling_fee,transport_fee,carrier_name,carrier_reference,clock_timestamp(),clock_timestamp()+interval '24 hours'
    FROM public.pickup_transport_quotes WHERE id=q RETURNING id INTO second_quote;
  UPDATE public.pickup_settings SET partner_payment_enabled=true WHERE id=true;
  ALTER TABLE public.order_items DISABLE TRIGGER trg_decrement_stock;
  ALTER TABLE public.order_items DISABLE TRIGGER trg_notify_new_order;
  EXECUTE 'SET LOCAL ROLE service_role';
  second_reservation:=public.pickup_begin_provider_payment(buyer,second_quote,total_due,item_prices,'Test customer','0200000000','MTN','0240000000');
  second_order:=(second_reservation->>'order_id')::uuid;
  IF public.finalize_verified_order_payment(second_order,second_reservation->>'reference',total_due) IS DISTINCT FROM 'finalized'
    THEN RAISE EXCEPTION 'Second verified order failed'; END IF;
  RESET ROLE;
  ALTER TABLE public.order_items ENABLE TRIGGER trg_notify_new_order;
  ALTER TABLE public.order_items ENABLE TRIGGER trg_decrement_stock;
  SELECT id INTO second_parcel FROM public.pickup_parcels WHERE order_id=second_order;
  IF (SELECT max_parcel_capacity FROM public.pickup_stations WHERE id=st) IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Capacity fixture not one'; END IF;
  PERFORM pg_temp.quote_actor(seller);
  IF public.pickup_dispatch_parcel(second_parcel) IS DISTINCT FROM 'dispatched' THEN RAISE EXCEPTION 'Collected parcel did not free capacity'; END IF;
  RESET ROLE;
  -- Non-partner payment smoke test. This synthetic legacy order is not
  -- a partner assignment; the original verified-payment logic must still work.
  ordinary_ref:='TEST-LEGACY-'||gen_random_uuid()::text;
  INSERT INTO public.orders(user_id,total,item_count,status,payment_status,payment_method,payment_reference,
    delivery_name,delivery_phone,delivery_region,delivery_city,delivery_address,delivery_type,shipping_fee,discount,store_credit_applied)
    VALUES(buyer,25,1,'pending_payment','pending','online',ordinary_ref,'Test customer','0200000000','Ashanti','Kumasi','Test address','door',0,0,0)
    RETURNING id INTO ordinary_id;
  EXECUTE 'SET LOCAL ROLE service_role';
  IF public.finalize_verified_order_payment(ordinary_id,ordinary_ref,25) IS DISTINCT FROM 'finalized'
    OR public.finalize_verified_order_payment(ordinary_id,ordinary_ref,25) IS DISTINCT FROM 'already_paid' THEN
    RAISE EXCEPTION 'Ordinary payment regression'; END IF;
  RESET ROLE;
  IF EXISTS(SELECT 1 FROM public.pickup_parcels WHERE order_id=ordinary_id) OR NOT EXISTS(
    SELECT 1 FROM public.orders WHERE id=ordinary_id AND payment_status='paid' AND amount_paid=25 AND status='placed'
  ) THEN RAISE EXCEPTION 'Ordinary payment path changed'; END IF;
  -- Ordinary confirmation must still release escrow immediately, even
  -- while the separate partner release gate is disabled.
  INSERT INTO public.order_items(order_id,product_id,name,price,qty,seller_id,fulfillment_status)
    VALUES(ordinary_id,NULL,'Rollback ordinary sale',25,1,seller,'processing') RETURNING id INTO ordinary_item;
  UPDATE public.order_items SET fulfillment_status='delivered' WHERE id=ordinary_item;
  SELECT seller_net INTO ordinary_net FROM public.order_items WHERE id=ordinary_item;
  SELECT balance INTO ordinary_balance FROM public.seller_wallets WHERE user_id=seller;
  IF ordinary_net IS NULL OR ordinary_net<=0 THEN RAISE EXCEPTION 'Ordinary sale fixture requires positive net'; END IF;
  PERFORM pg_temp.quote_actor(buyer);
  PERFORM public.confirm_order_received(ordinary_id);
  RESET ROLE;
  IF NOT EXISTS(SELECT 1 FROM public.order_items WHERE id=ordinary_item AND escrow_released=true)
    OR (SELECT balance FROM public.seller_wallets WHERE user_id=seller) IS DISTINCT FROM ordinary_balance+ordinary_net
    OR EXISTS(SELECT 1 FROM public.pickup_seller_escrow_releases WHERE item_id=ordinary_item) THEN
    RAISE EXCEPTION 'Ordinary escrow confirmation regression'; END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_station_earnings WHERE order_id IN (second_order,ordinary_id)) THEN RAISE EXCEPTION 'Uncollected or ordinary order accrued station fees'; END IF;
  IF (SELECT to_jsonb(pr) FROM public.products pr WHERE pr.id=product) IS DISTINCT FROM snapshot THEN RAISE EXCEPTION 'Fixture changed product'; END IF;
  RAISE NOTICE 'PASS: transport cost variance, seller scope, immutable claim, dispute hold, transfer replay, shared payout reference and separate wallets';
END $$;
ROLLBACK;
