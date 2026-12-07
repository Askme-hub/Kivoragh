-- Run AFTER 0045. Temporary fixtures only; roll back.
BEGIN;
CREATE FUNCTION pg_temp.identity_actor(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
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
CREATE FUNCTION pg_temp.identity_expect_error(_sql text,_expected text) RETURNS void LANGUAGE plpgsql AS $$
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
  adm uuid; seller uuid; seller_name text; own uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid();
  manager_id uuid:=gen_random_uuid(); agent uuid:=gen_random_uuid();
  st uuid; l uuid; p uuid; code text; m jsonb; a jsonb; actual jsonb; expected jsonb;
  d jsonb:='{"business_name":"Rollback Identity Test","contact_phone":"0200000000","region":"Ashanti","district":"Kumasi","town":"Adum","physical_address":"Test address","opening_hours":{"mon":"08:00-18:00"},"operating_days":["mon"],"collection_services":["parcel_collection"]}';
BEGIN
  SELECT user_id INTO adm FROM public.user_roles WHERE role='admin' LIMIT 1;
  SELECT user_id,shop_name INTO seller,seller_name FROM public.seller_profiles WHERE status='approved' AND user_id<>adm AND NOT public.has_role(user_id,'admin') LIMIT 1;
  IF adm IS NULL OR seller IS NULL THEN RAISE EXCEPTION 'An admin and a separate approved seller are required'; END IF;
  PERFORM pg_temp.identity_actor(own);
  st:=public.pickup_save_application(NULL,d);
  SELECT station_code INTO code FROM public.pickup_stations WHERE id=st;
  PERFORM public.pickup_submit_application(st);
  PERFORM pg_temp.identity_actor(adm);
  PERFORM public.pickup_admin_review(st,'approve');
  PERFORM public.pickup_set_marketplace_fee_limit(20);
  PERFORM pg_temp.identity_actor(own);
  l:=public.pickup_publish_listing(st,'0200000001',3,5,8);
  m:=public.pickup_create_member_invite(st,'Test manager','manager');
  a:=public.pickup_create_member_invite(st,'Test agent','collection_agent');
  PERFORM pg_temp.identity_actor(manager_id);
  PERFORM public.pickup_accept_invite(m->>'invitation_token');
  PERFORM pg_temp.identity_actor(agent);
  PERFORM public.pickup_accept_invite(a->>'invitation_token');
  PERFORM pg_temp.identity_actor(own);
  PERFORM public.pickup_manage_member((m->>'member_id')::uuid,'approve');
  PERFORM public.pickup_manage_member((a->>'member_id')::uuid,'approve');
  PERFORM pg_temp.identity_actor(seller);
  p:=public.pickup_request_priced_partnership(st,l,NULL);
  expected:=jsonb_build_object('partnership_id',p,'station_name','Rollback Identity Test','station_code',code,'seller_shop_name',seller_name);
  SELECT to_jsonb(x) INTO actual FROM public.pickup_partnership_identities(ARRAY[p]) x;
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Wrong seller-side business identity: %',actual; END IF;
  PERFORM pg_temp.identity_actor(own);
  PERFORM public.pickup_pause_listing(st);
  SELECT to_jsonb(x) INTO actual FROM public.pickup_partnership_identities(ARRAY[p]) x;
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Wrong owner-side identity'; END IF;
  PERFORM pg_temp.identity_actor(manager_id);
  SELECT to_jsonb(x) INTO actual FROM public.pickup_partnership_identities(ARRAY[p]) x;
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Wrong manager-side identity'; END IF;
  PERFORM pg_temp.identity_actor(agent);
  IF EXISTS(SELECT 1 FROM public.pickup_partnership_identities(ARRAY[p])) THEN RAISE EXCEPTION 'Agent can see commercial partnership identity'; END IF;
  PERFORM pg_temp.identity_actor(stranger);
  IF EXISTS(SELECT 1 FROM public.pickup_partnership_identities(ARRAY[p])) THEN RAISE EXCEPTION 'Unrelated user can see partnership identity'; END IF;
  PERFORM pg_temp.identity_actor(NULL);
  PERFORM pg_temp.identity_expect_error(format('SELECT * FROM public.pickup_partnership_identities(ARRAY[%L::uuid])',p),'permission denied');
  PERFORM pg_temp.identity_actor(own);
  PERFORM public.pickup_manage_member((m->>'member_id')::uuid,'revoke');
  PERFORM pg_temp.identity_actor(manager_id);
  IF EXISTS(SELECT 1 FROM public.pickup_partnership_identities(ARRAY[p])) THEN RAISE EXCEPTION 'Revoked manager retains access'; END IF;
  PERFORM pg_temp.identity_actor(adm);
  SELECT to_jsonb(x) INTO actual FROM public.pickup_partnership_identities(ARRAY[p]) x;
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Wrong admin-side identity'; END IF;
  PERFORM pg_temp.identity_expect_error(format('SELECT * FROM public.pickup_partnership_identities(array_fill(%L::uuid,ARRAY[51]))',p),'Supply up to 50');
  PERFORM pg_temp.identity_actor(seller);
  SELECT to_jsonb(x) INTO actual FROM public.pickup_partnership_identities(ARRAY[p]) x;
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Paused listing lost seller identity'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS: business labels, paused listing history, roles and batch limit';
END $$;
ROLLBACK;
