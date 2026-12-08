-- Run AFTER 0049 in a privileged SQL editor during a quiet period.
-- Reuses the tested synthetic custody fixtures and adds workspace access checks.
-- Two synthetic orders, no real products, no payment requests, all rolled back.
-- Named INSERT side-effect triggers are temporarily isolated for fixture creation.
-- No FK, RLS, payment-integrity or parcel-security controls are disabled.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE FUNCTION pg_temp.parcel_actor(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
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
CREATE FUNCTION pg_temp.parcel_expect_error(_sql text,_expected text) RETURNS void LANGUAGE plpgsql AS $$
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
  adm uuid; seller uuid; buyer uuid; ord uuid:=gen_random_uuid(); ord2 uuid:=gen_random_uuid(); own uuid:=gen_random_uuid(); agent uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  st uuid; l uuid; p uuid; offer uuid; parcel uuid; parcel2 uuid; barcode text; inv jsonb; received jsonb; before_orders jsonb; before_items jsonb; workspace jsonb; challenge jsonb; reply jsonb; wrong_code text; first_code text; final_code text; n integer;
  d jsonb:='{"business_name":"Rollback Parcel Test","contact_phone":"0200000000","region":"Ashanti","district":"Kumasi","town":"Adum","physical_address":"Test address","opening_hours":{"mon":"08:00-18:00"},"operating_days":["mon"],"collection_services":["parcel_collection"],"max_parcel_capacity":1}';
BEGIN
  SELECT user_id INTO adm FROM public.user_roles WHERE role='admin' LIMIT 1;
  IF adm IS NULL THEN RAISE EXCEPTION 'An administrator is required'; END IF;
  SELECT user_id INTO seller FROM public.seller_profiles
    WHERE status='approved' AND user_id<>adm AND NOT public.has_role(user_id,'admin') LIMIT 1;
  SELECT pr.id INTO buyer FROM public.profiles pr JOIN auth.users u ON u.id=pr.id
    WHERE pr.id<>seller LIMIT 1;
  IF seller IS NULL OR buyer IS NULL THEN
    RAISE EXCEPTION 'Test requires an approved non-admin seller and a separate existing account';
  END IF;
  IF (SELECT parcel_operations_enabled FROM public.pickup_settings WHERE id=true) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Parcel operations must remain disabled before release';
  END IF;

  IF (SELECT collection_verification_enabled FROM public.pickup_settings WHERE id=true) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Collection verification must remain disabled before release';
  END IF;

  -- Hold the write locks until rollback. This avoids exposing temporary trigger
  -- changes to other sessions. Never disable ALL triggers or session replication.
  LOCK TABLE public.orders,public.order_items IN SHARE ROW EXCLUSIVE MODE;
  ALTER TABLE public.orders DISABLE TRIGGER trg_order_status;
  ALTER TABLE public.order_items DISABLE TRIGGER trg_decrement_stock;
  ALTER TABLE public.order_items DISABLE TRIGGER trg_notify_new_order;
  ALTER TABLE public.order_items DISABLE TRIGGER trg_set_order_item_seller;

  INSERT INTO public.orders(id,user_id,order_number,item_count,total,amount_paid,
    delivery_type,payment_method,payment_status,status,refund_status)
  VALUES
    (ord,buyer,'TEST-KVP-'||ord::text,1,100,100,'pickup','online','paid','placed','none'),
    (ord2,buyer,'TEST-KVP-'||ord2::text,1,120,120,'pickup','online','paid','placed','none');
  INSERT INTO public.order_items(order_id,seller_id,product_id,name,price,qty,fulfillment_status)
  VALUES
    (ord,seller,NULL,'Rollback parcel fixture A',100,1,'processing'),
    (ord2,seller,NULL,'Rollback parcel fixture B',120,1,'processing');

  -- Restore named triggers before exercising parcel RPCs. The final rollback
  -- also restores their exact original enabled state, even on an error.
  ALTER TABLE public.order_items ENABLE TRIGGER trg_set_order_item_seller;
  ALTER TABLE public.order_items ENABLE TRIGGER trg_notify_new_order;
  ALTER TABLE public.order_items ENABLE TRIGGER trg_decrement_stock;
  ALTER TABLE public.orders ENABLE TRIGGER trg_order_status;

  SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) INTO before_orders
    FROM public.orders o WHERE o.id IN (ord,ord2);
  SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) INTO before_items
    FROM public.order_items i WHERE i.order_id IN (ord,ord2);
  PERFORM pg_temp.parcel_actor(own);
  st:=public.pickup_save_application(NULL,d);
  PERFORM public.pickup_submit_application(st);
  PERFORM pg_temp.parcel_actor(adm);
  PERFORM public.pickup_admin_review(st,'approve');
  PERFORM public.pickup_set_marketplace_fee_limit(20);
  PERFORM pg_temp.parcel_actor(own);
  l:=public.pickup_publish_listing(st,'0200000001',3,5,8);
  inv:=public.pickup_create_member_invite(st,'Test collection agent','collection_agent');
  PERFORM pg_temp.parcel_actor(agent);
  PERFORM public.pickup_accept_invite(inv->>'invitation_token');
  PERFORM pg_temp.parcel_actor(own);
  PERFORM public.pickup_manage_member((inv->>'member_id')::uuid,'approve');
  PERFORM pg_temp.parcel_actor(seller);
  p:=public.pickup_request_priced_partnership(st,l,NULL);
  SELECT id INTO offer FROM public.pickup_partnership_offers WHERE partnership_id=p;
  PERFORM pg_temp.parcel_actor(own);
  PERFORM public.pickup_respond_to_offer(offer,'accepted');

  -- Trusted checkout creation is not exposed yet. Privileged insert is a test fixture only.
  RESET ROLE;
  PERFORM pg_temp.parcel_expect_error(format('INSERT INTO public.pickup_parcels(order_id,seller_id,station_id,partnership_id,accepted_offer_id,parcel_size,handling_fee) VALUES(%L,%L,%L,%L,%L,''small'',0)',ord,seller,st,p,offer),'Latest accepted fee required');
  INSERT INTO public.pickup_parcels(order_id,seller_id,station_id,partnership_id,accepted_offer_id,parcel_size,handling_fee)
    VALUES(ord,seller,st,p,offer,'small',3) RETURNING id,pickup_parcels.barcode INTO parcel,barcode;
  INSERT INTO public.pickup_parcels(order_id,seller_id,station_id,partnership_id,accepted_offer_id,parcel_size,handling_fee)
    VALUES(ord2,seller,st,p,offer,'medium',5) RETURNING id INTO parcel2;
  PERFORM pg_temp.parcel_actor(seller);
  workspace:=public.pickup_parcel_workspace(NULL,NULL,barcode,0);
  IF workspace->>'enabled'<>'false' OR workspace->>'collection_enabled'<>'false' OR jsonb_array_length(workspace->'parcels')<>1
     OR workspace->'parcels'->0->>'order_number' IS DISTINCT FROM 'TEST-KVP-'||ord::text
     OR (workspace->'parcels'->0->>'handling_fee')::numeric IS DISTINCT FROM 3::numeric THEN
    RAISE EXCEPTION 'Incorrect gated seller workspace result';
  END IF;
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_dispatch_parcel(%L)',parcel),'Parcel operations are disabled');
  PERFORM pg_temp.parcel_expect_error(format('UPDATE public.pickup_parcels SET status=''dispatched'' WHERE id=%L',parcel),'permission denied');
  PERFORM pg_temp.parcel_expect_error(format('DELETE FROM public.pickup_parcels WHERE id=%L',parcel),'permission denied');
  RESET ROLE;
  UPDATE public.pickup_settings SET parcel_operations_enabled=true WHERE id=true;

  PERFORM pg_temp.parcel_actor(NULL);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_dispatch_parcel(%L)',parcel),'permission denied');
  PERFORM pg_temp.parcel_expect_error('SELECT * FROM public.pickup_parcels','permission denied');
  PERFORM pg_temp.parcel_expect_error('SELECT public.pickup_parcel_workspace()','permission denied');
  PERFORM pg_temp.parcel_actor(outsider);
  IF EXISTS(SELECT 1 FROM public.pickup_parcels WHERE id=parcel) THEN RAISE EXCEPTION 'Outsider can read parcel'; END IF;
  PERFORM pg_temp.parcel_expect_error('SELECT public.pickup_parcel_workspace()','Approved seller required');
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_parcel_workspace(%L)',st),'Station operator required');
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_dispatch_parcel(%L)',parcel),'Parcel unavailable');
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_receive_parcel(%L,%L)',st,barcode),'Station operator required');
  PERFORM pg_temp.parcel_actor(agent);
  IF EXISTS(SELECT 1 FROM public.pickup_parcels WHERE id=parcel) THEN RAISE EXCEPTION 'Agent can see commercial parcel row'; END IF;
  workspace:=public.pickup_parcel_workspace(st,NULL,NULL,0);
  IF workspace->>'enabled'<>'true' OR jsonb_array_length(workspace->'parcels')<>0 THEN RAISE EXCEPTION 'Agent can see prepared parcels'; END IF;
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_receive_parcel(%L,%L)',st,barcode),'Dispatched parcel unavailable');
  PERFORM pg_temp.parcel_actor(seller);
  IF public.pickup_dispatch_parcel(parcel)<>'dispatched' OR public.pickup_dispatch_parcel(parcel)<>'dispatched' THEN RAISE EXCEPTION 'Dispatch retry failed'; END IF;
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_dispatch_parcel(%L)',parcel2),'Station parcel capacity reached');
  PERFORM pg_temp.parcel_actor(agent);
  workspace:=public.pickup_parcel_workspace(st,'dispatched',barcode,0);
  IF jsonb_array_length(workspace->'parcels')<>1 OR workspace->'parcels'->0->>'barcode' IS DISTINCT FROM barcode
     OR (workspace->'parcels'->0) ?| ARRAY['handling_fee','order_number','order_id','seller_id','user_id','delivery_phone','delivery_name','delivery_address','station_address'] THEN
     RAISE EXCEPTION 'Station read model exposed private data or wrong parcel';
  END IF;
  workspace:=public.pickup_parcel_workspace(st,NULL,barcode,25);
  IF jsonb_array_length(workspace->'parcels')<>0 THEN RAISE EXCEPTION 'Workspace pagination failed'; END IF;
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_parcel_workspace(%L,''invalid_status'')',st),'Invalid parcel filter');
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_parcel_workspace(%L,NULL,NULL,-1)',st),'Invalid parcel filter');
  received:=public.pickup_receive_parcel(st,barcode);
  workspace:=public.pickup_parcel_workspace(st,'received',barcode,0);
  IF jsonb_array_length(workspace->'parcels')<>1 THEN RAISE EXCEPTION 'Received parcel missing from workspace'; END IF;
  IF received->>'status'<>'received' OR received ? 'handling_fee' OR received ? 'order_id' OR received ? 'seller_id' THEN RAISE EXCEPTION 'Invalid safe receipt response'; END IF;
  IF public.pickup_receive_parcel(st,barcode) IS DISTINCT FROM received THEN RAISE EXCEPTION 'Receipt retry changed result'; END IF;
  -- Both the actual order owner and independent station operator are required.
  PERFORM pg_temp.parcel_actor(buyer);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_issue_collection_code(%L)',parcel),'Collection verification is disabled');
  workspace:=public.pickup_customer_collection(ord);
  IF workspace->>'enabled'<>'false' OR (workspace->'parcels'->0->>'code_available')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'Customer gate bypass'; END IF;
  RESET ROLE;
  UPDATE public.pickup_settings SET collection_verification_enabled=true,verification_method='id_and_otp' WHERE id=true;
  PERFORM pg_temp.parcel_actor(buyer);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_issue_collection_code(%L)',parcel),'Configured verification method is not supported yet');
  RESET ROLE;
  UPDATE public.pickup_settings SET verification_method='otp' WHERE id=true;
  PERFORM pg_temp.parcel_actor(NULL);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_issue_collection_code(%L)',parcel),'permission denied');
  PERFORM pg_temp.parcel_actor(seller);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_issue_collection_code(%L)',parcel),'Parcel unavailable');
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_customer_collection(%L)',ord),'Order unavailable');
  PERFORM pg_temp.parcel_actor(agent);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_issue_collection_code(%L)',parcel),'Parcel unavailable');
  PERFORM pg_temp.parcel_expect_error('SELECT * FROM public.pickup_collection_challenges','permission denied');
  PERFORM pg_temp.parcel_expect_error('SELECT * FROM public.pickup_collection_proofs','permission denied');
  PERFORM pg_temp.parcel_actor(buyer);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_issue_collection_code(%L)',parcel2),'Eligible prepaid received parcel required');
  challenge:=public.pickup_issue_collection_code(parcel);
  first_code:=challenge->>'code';
  IF first_code IS NULL OR length(first_code) <> 8
     OR translate(first_code, '0123456789', '') <> '' THEN
    RAISE EXCEPTION 'Invalid generated collection code';
  END IF;
  wrong_code:=CASE WHEN left(first_code,1)='0' THEN '1' ELSE '0' END||substr(first_code,2);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_issue_collection_code(%L)',parcel),'Collection code request limit reached');
  PERFORM pg_temp.parcel_actor(outsider);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_confirm_collection(%L,%L,%L)',st,barcode,first_code),'Station operator required');
  PERFORM pg_temp.parcel_actor(agent);
  FOR n IN 1..5 LOOP
    reply:=public.pickup_confirm_collection(st,barcode,wrong_code);
    IF reply->>'reason'<>'invalid_code' OR (reply->>'attempts_remaining')::integer IS DISTINCT FROM 5-n THEN RAISE EXCEPTION 'Wrong attempt accounting'; END IF;
  END LOOP;
  reply:=public.pickup_confirm_collection(st,barcode,first_code);
  IF reply->>'reason'<>'code_unavailable' THEN RAISE EXCEPTION 'Attempt lock bypass'; END IF;
  -- Simulate time passing for test-only challenges. No real customer data is edited.
  RESET ROLE;
  UPDATE public.pickup_collection_challenges SET issued_at=clock_timestamp()-interval '2 minutes' WHERE parcel_id=parcel;
  PERFORM pg_temp.parcel_actor(buyer);
  challenge:=public.pickup_issue_collection_code(parcel);
  RESET ROLE;
  UPDATE public.pickup_collection_challenges SET issued_at=clock_timestamp()-interval '12 minutes',expires_at=clock_timestamp()-interval '1 minute'
    WHERE parcel_id=parcel AND revoked_at IS NULL AND consumed_at IS NULL;
  PERFORM pg_temp.parcel_actor(agent);
  reply:=public.pickup_confirm_collection(st,barcode,challenge->>'code');
  IF reply->>'reason'<>'code_unavailable' THEN RAISE EXCEPTION 'Expired code accepted'; END IF;
  PERFORM pg_temp.parcel_actor(buyer);
  challenge:=public.pickup_issue_collection_code(parcel);
  final_code:=challenge->>'code';
  RESET ROLE;
  UPDATE public.pickup_collection_challenges SET issued_at=clock_timestamp()-interval '2 minutes'
    WHERE parcel_id=parcel AND revoked_at IS NULL AND consumed_at IS NULL;
  PERFORM pg_temp.parcel_actor(buyer);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_issue_collection_code(%L)',parcel),'Collection code request limit reached');
  PERFORM pg_temp.parcel_actor(agent);
  reply:=public.pickup_confirm_collection(st,barcode,final_code);
  IF reply->>'ok'<>'true' OR reply->>'status'<>'collected' OR reply ? 'customer_id' THEN RAISE EXCEPTION 'Collection proof failed'; END IF;
  workspace:=public.pickup_parcel_workspace(st,'collected',barcode,0);
  IF workspace->>'collection_enabled'<>'true' OR jsonb_array_length(workspace->'parcels')<>1
     OR workspace->'parcels'->0->>'status'<>'collected'
     OR workspace->'parcels'->0->>'collected_at' IS NULL
     OR (workspace->'parcels'->0) ?| ARRAY['customer_id','collected_by','challenge_id','handling_fee','order_number'] THEN
    RAISE EXCEPTION 'Station collection projection incorrect';
  END IF;
  workspace:=public.pickup_parcel_workspace(st,'received',barcode,0);
  IF jsonb_array_length(workspace->'parcels')<>0 THEN RAISE EXCEPTION 'Collected parcel still appears as awaiting collection'; END IF;
  reply:=public.pickup_confirm_collection(st,barcode,final_code);
  IF reply->>'reason'<>'already_collected' THEN RAISE EXCEPTION 'Collection replay accepted'; END IF;
  PERFORM pg_temp.parcel_actor(buyer);
  workspace:=public.pickup_customer_collection(ord);
  IF workspace->'parcels'->0->>'barcode' IS DISTINCT FROM barcode OR workspace->'parcels'->0->>'status'<>'collected' OR (workspace->'parcels'->0->>'code_available')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'Customer proof view incorrect'; END IF;
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_issue_collection_code(%L)',parcel),'Parcel already collected');
  PERFORM pg_temp.parcel_actor(seller);
  workspace:=public.pickup_parcel_workspace(NULL,'collected',barcode,0);
  IF jsonb_array_length(workspace->'parcels')<>1 OR workspace->'parcels'->0->>'status'<>'collected' THEN RAISE EXCEPTION 'Seller collection projection incorrect'; END IF;
  RESET ROLE;
  IF (SELECT count(*) FROM public.pickup_collection_proofs WHERE parcel_id=parcel)<>1 THEN RAISE EXCEPTION 'Missing or duplicate collection proof'; END IF;
  IF (SELECT count(*) FROM public.pickup_collection_challenges WHERE parcel_id=parcel AND consumed_at IS NOT NULL)<>1 THEN RAISE EXCEPTION 'Code not consumed once'; END IF;
  PERFORM pg_temp.parcel_expect_error(format('UPDATE public.pickup_collection_proofs SET collected_by=%L WHERE parcel_id=%L',outsider,parcel),'immutable');
  PERFORM pg_temp.parcel_actor(own);
  IF (SELECT count(*) FROM public.pickup_parcel_events WHERE parcel_id=parcel)<>2 THEN RAISE EXCEPTION 'Missing or duplicate custody events'; END IF;
  IF (SELECT status FROM public.pickup_parcels WHERE id=parcel)<>'received' THEN RAISE EXCEPTION 'Receipt state missing'; END IF;
  PERFORM public.pickup_manage_member((inv->>'member_id')::uuid,'revoke');
  PERFORM pg_temp.parcel_actor(agent);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_receive_parcel(%L,%L)',st,barcode),'Station operator required');
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_parcel_workspace(%L)',st),'Station operator required');
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_confirm_collection(%L,%L,%L)',st,barcode,final_code),'Station operator required');

  RESET ROLE;
  IF (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM public.orders o WHERE o.id IN (ord,ord2)) IS DISTINCT FROM before_orders
    OR (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.order_items i WHERE i.order_id IN (ord,ord2)) IS DISTINCT FROM before_items THEN
    RAISE EXCEPTION 'Parcel operation altered fixture order records';
  END IF;
  PERFORM pg_temp.parcel_expect_error(format('UPDATE public.pickup_parcel_events SET actor_id=%L WHERE parcel_id=%L',outsider,parcel),'immutable');
  RAISE NOTICE 'PASS: custody, workspace, customer-only codes, expiry, issuance and attempt limits, replay prevention, immutable handover proof and unchanged order records';
END $$;
ROLLBACK;
