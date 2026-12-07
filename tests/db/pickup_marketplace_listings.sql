-- Run as privileged SQL editor AFTER applying 0041. No persistent fixture rows.
BEGIN;
CREATE FUNCTION pg_temp.marketplace_actor(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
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
CREATE FUNCTION pg_temp.marketplace_expect_error(_sql text,_expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE _sql;
  EXCEPTION WHEN OTHERS THEN
    IF strpos(SQLERRM,_expected)=0 THEN RAISE; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Expected rejection: %',_expected;
END $$;
DO $$
DECLARE
  adm uuid; seller uuid; owner_id uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid();
  st uuid; v1 uuid; v2 uuid; v3 uuid; code text; n integer; fee numeric;
  data jsonb:='{"business_name":"Rollback Test Pickup","contact_phone":"0200000000","region":"Ashanti","district":"Kumasi","town":"Adum","physical_address":"Test address","latitude":6.7,"longitude":-1.6,"opening_hours":{"mon":"08:00-18:00"},"operating_days":["mon"],"collection_services":["parcel_collection","cod_collection","returns_dropoff"]}';
BEGIN
  SELECT user_id INTO adm FROM public.user_roles WHERE role='admin' LIMIT 1;
  SELECT user_id INTO seller FROM public.seller_profiles WHERE status='approved' AND user_id<>adm AND NOT public.has_role(user_id,'admin') LIMIT 1;
  IF adm IS NULL OR seller IS NULL THEN RAISE EXCEPTION 'Test requires one existing administrator and a separate approved seller'; END IF;

  PERFORM pg_temp.marketplace_actor(NULL);
  PERFORM pg_temp.marketplace_expect_error('SELECT * FROM public.pickup_marketplace_list()','permission denied');
  PERFORM pg_temp.marketplace_expect_error('SELECT * FROM public.pickup_station_listing_versions','permission denied');

  PERFORM pg_temp.marketplace_actor(owner_id);
  st:=public.pickup_save_application(NULL,data);
  SELECT station_code INTO code FROM public.pickup_stations WHERE id=st;
  PERFORM pg_temp.marketplace_expect_error(format('SELECT public.pickup_publish_listing(%L::uuid,''0200000001'',3,5,8)',st),'Approved station owner required');
  PERFORM public.pickup_submit_application(st);

  PERFORM pg_temp.marketplace_actor(adm);
  PERFORM public.pickup_admin_review(st,'approve');
  PERFORM public.pickup_set_marketplace_fee_limit(20);
  SELECT count(*) INTO n FROM public.pickup_marketplace_list(NULL,code);
  IF n<>0 THEN RAISE EXCEPTION 'Unconfigured station unexpectedly listed'; END IF;

  PERFORM pg_temp.marketplace_actor(stranger);
  PERFORM pg_temp.marketplace_expect_error('SELECT * FROM public.pickup_marketplace_list()','Approved seller required');
  PERFORM pg_temp.marketplace_expect_error(format('SELECT public.pickup_publish_listing(%L::uuid,''0200000001'',3,5,8)',st),'Approved station owner required');
  PERFORM pg_temp.marketplace_expect_error('SELECT public.pickup_set_marketplace_fee_limit(999)','Administrator required');

  PERFORM pg_temp.marketplace_actor(owner_id);
  PERFORM pg_temp.marketplace_expect_error(format('SELECT public.pickup_publish_listing(%L::uuid,''bad'',3,5,8)',st),'Enter a public business phone number');
  PERFORM pg_temp.marketplace_expect_error(format('SELECT public.pickup_publish_listing(%L::uuid,''0200000001'',21,5,8)',st),'Fees must be valid');
  PERFORM pg_temp.marketplace_expect_error(format('SELECT public.pickup_publish_listing(%L::uuid,''0200000001'',-1,5,8)',st),'Fees must be valid');
  PERFORM pg_temp.marketplace_expect_error(format('SELECT public.pickup_publish_listing(%L::uuid,''0200000001'',3.001,5,8)',st),'Fees must be valid');
  v1:=public.pickup_publish_listing(st,'0200000001',3,5,8,2,3,'Test business contact',false);
  PERFORM pg_temp.marketplace_expect_error(format('UPDATE public.pickup_station_listing_versions SET small_parcel_fee=0 WHERE id=%L::uuid',v1),'permission denied');

  PERFORM pg_temp.marketplace_actor(seller);
  IF NOT EXISTS(SELECT 1 FROM public.pickup_marketplace_list(NULL,code)
    WHERE listing_id=v1 AND public_phone='0200000001' AND small_parcel_fee=3
      AND latitude IS NULL AND longitude IS NULL AND version_number=1) THEN
    RAISE EXCEPTION 'Seller listing missing or private registration data exposed';
  END IF;
  SELECT count(*) INTO n FROM public.pickup_station_listing_versions WHERE station_id=st;
  IF n<>0 THEN RAISE EXCEPTION 'Seller can read private listing history'; END IF;

  PERFORM pg_temp.marketplace_actor(owner_id);
  v2:=public.pickup_publish_listing(st,'0200000001',4,6,9,NULL,NULL,'Test new rate',true);
  SELECT small_parcel_fee INTO fee FROM public.pickup_station_listing_versions WHERE id=v1;
  IF fee IS DISTINCT FROM 3::numeric THEN RAISE EXCEPTION 'Original price changed'; END IF;
  PERFORM pg_temp.marketplace_actor(seller);
  SELECT count(*) INTO n FROM public.pickup_marketplace_list(NULL,code);
  IF n<>1 OR NOT EXISTS(SELECT 1 FROM public.pickup_marketplace_list(NULL,code)
    WHERE listing_id=v2 AND version_number=2 AND small_parcel_fee=4
      AND latitude=6.7 AND longitude=-1.6 AND NOT ('cod_collection'=ANY(collection_services))) THEN
    RAISE EXCEPTION 'Latest rate, optional services or opt-in map pin incorrect';
  END IF;

  PERFORM pg_temp.marketplace_actor(adm);
  PERFORM public.pickup_admin_review(st,'suspend','Test suspension');
  PERFORM pg_temp.marketplace_actor(seller);
  SELECT count(*) INTO n FROM public.pickup_marketplace_list(NULL,code);
  IF n<>0 THEN RAISE EXCEPTION 'Suspended station remains visible'; END IF;
  PERFORM pg_temp.marketplace_actor(owner_id);
  PERFORM pg_temp.marketplace_expect_error(format('SELECT public.pickup_publish_listing(%L::uuid,''0200000001'',3,5,8)',st),'Approved station owner required');

  PERFORM pg_temp.marketplace_actor(adm);
  PERFORM public.pickup_admin_review(st,'reactivate');
  PERFORM pg_temp.marketplace_actor(seller);
  SELECT count(*) INTO n FROM public.pickup_marketplace_list(NULL,code);
  IF n<>0 THEN RAISE EXCEPTION 'Station relisted without explicit republishing'; END IF;

  PERFORM pg_temp.marketplace_actor(owner_id);
  v3:=public.pickup_publish_listing(st,'0200000001',4,6,9);
  PERFORM pg_temp.marketplace_actor(seller);
  IF NOT EXISTS(SELECT 1 FROM public.pickup_marketplace_list(NULL,code) WHERE listing_id=v3) THEN
    RAISE EXCEPTION 'Republished station missing';
  END IF;
  PERFORM pg_temp.marketplace_actor(adm);
  PERFORM public.pickup_set_marketplace_fee_limit(5);
  PERFORM pg_temp.marketplace_actor(seller);
  IF EXISTS(SELECT 1 FROM public.pickup_marketplace_list(NULL,code)) THEN RAISE EXCEPTION 'Over-limit listing remains discoverable'; END IF;
  PERFORM pg_temp.marketplace_actor(adm);
  PERFORM public.pickup_set_marketplace_fee_limit(20);
  PERFORM pg_temp.marketplace_actor(owner_id);
  PERFORM public.pickup_pause_listing(st);
  PERFORM pg_temp.marketplace_actor(seller);
  IF EXISTS(SELECT 1 FROM public.pickup_marketplace_list(NULL,code)) THEN RAISE EXCEPTION 'Paused listing remains discoverable'; END IF;

  RESET ROLE;
  PERFORM pg_temp.marketplace_expect_error(format('UPDATE public.pickup_station_listing_versions SET small_parcel_fee=0 WHERE id=%L::uuid',v1),'Advertised price versions are immutable');
  RAISE NOTICE 'PASS: Phase 2A listing permissions, fee validation, immutable versions, safe discovery, pause, suspension and reactivation checks';
END $$;
ROLLBACK;
