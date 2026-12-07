-- Run after 0050. Uses one existing approved in-stock non-food product read-only.
-- No orders, stock changes, payment requests or notifications. Roll back all fixtures.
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
  st uuid; l uuid; p uuid; offer uuid; next_offer uuid; q uuid; q2 uuid; q3 uuid; cart jsonb; snapshot jsonb; options jsonb; result jsonb; row_data jsonb;
  d jsonb:='{"business_name":"Rollback Quote Test","contact_phone":"0200000000","region":"Ashanti","district":"Kumasi","town":"Adum","physical_address":"Test address","opening_hours":{"mon":"08:00-18:00"},"operating_days":["mon"],"collection_services":["parcel_collection"]}';
BEGIN
  SELECT user_id INTO adm FROM public.user_roles WHERE role='admin' LIMIT 1;
  SELECT pr.id,pr.seller_id INTO product,seller
    FROM public.products pr JOIN public.seller_profiles sp ON sp.user_id=pr.seller_id
    WHERE pr.approval_status='approved' AND pr.stock>=1 AND sp.status='approved'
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
  IF public.pickup_cancel_transport_quote(q)<>'cancelled' OR public.pickup_cancel_transport_quote(q)<>'cancelled' THEN RAISE EXCEPTION 'Quote cancellation retry failed'; END IF;
  q2:=public.pickup_request_transport_quote(st,cart);
  IF q2=q THEN RAISE EXCEPTION 'Cancelled quote reused'; END IF;
  PERFORM pg_temp.quote_actor(own);
  next_offer:=public.pickup_propose_partnership_rates(p,offer,4,6,9);
  PERFORM pg_temp.quote_actor(seller);
  PERFORM public.pickup_respond_to_offer(next_offer,'accepted');
  PERFORM pg_temp.quote_expect_error(format('SELECT public.pickup_answer_transport_quote(%L,''quote'',''medium'',12.5,''Carrier'',''REF'')',q2),'Handling agreement changed');
  PERFORM pg_temp.quote_actor(buyer);
  q3:=public.pickup_request_transport_quote(st,cart);
  IF q3=q2 THEN RAISE EXCEPTION 'Stale fee quote reused'; END IF;
  PERFORM pg_temp.quote_actor(seller);
  IF public.pickup_answer_transport_quote(q3,'quote','medium',0,'Seller-funded transport','TEST-ZERO')<>'quoted' THEN RAISE EXCEPTION 'Zero-cost quote failed'; END IF;
  RESET ROLE;
  IF (SELECT handling_fee+transport_fee FROM public.pickup_transport_quotes WHERE id=q3) IS DISTINCT FROM 6::numeric THEN RAISE EXCEPTION 'New accepted fee not used'; END IF;
  UPDATE public.pickup_transport_quotes SET quoted_at=clock_timestamp()-interval '25 hours',quote_expires_at=clock_timestamp()-interval '1 hour' WHERE id=q3;
  PERFORM pg_temp.quote_actor(buyer);
  result:=public.pickup_transport_quote_workspace('customer',0);
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result->'quotes') x WHERE x->>'id'=q3::text AND x->>'status'='expired') THEN RAISE EXCEPTION 'Expired quote not marked'; END IF;
  RESET ROLE;
  IF (SELECT to_jsonb(pr) FROM public.products pr WHERE pr.id=product) IS DISTINCT FROM snapshot THEN RAISE EXCEPTION 'Quote modified product'; END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_parcels WHERE station_id=st) THEN RAISE EXCEPTION 'Quote created a parcel'; END IF;
  RAISE NOTICE 'PASS: quote gates, accepted rates, idempotence, privacy, price snapshot, cancellation, expiry and no inventory mutation';
END $$;
ROLLBACK;
