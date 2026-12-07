-- Run as privileged SQL editor AFTER applying 0044. Roll back all fixture rows.
BEGIN;
CREATE FUNCTION pg_temp.verify_actor(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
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
CREATE FUNCTION pg_temp.verify_expect_error(_sql text,_expected text) RETURNS void LANGUAGE plpgsql AS $$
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
  adm uuid; own uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid();
  mgr uuid:=gen_random_uuid(); st uuid; token text; code text; result jsonb; invite jsonb;
  d jsonb:='{"business_name":"Rollback Verification Test","contact_phone":"0200000000","region":"Ashanti","district":"Kumasi","town":"Adum","physical_address":"Test address","opening_hours":{"mon":"08:00-18:00"},"operating_days":["mon"],"collection_services":["parcel_collection"]}';
BEGIN
  SELECT user_id INTO adm FROM public.user_roles WHERE role='admin' LIMIT 1;
  IF adm IS NULL THEN RAISE EXCEPTION 'Test requires an existing administrator'; END IF;
  PERFORM pg_temp.verify_actor(own);
  st:=public.pickup_save_application(NULL,d);
  SELECT station_code INTO code FROM public.pickup_stations WHERE id=st;
  PERFORM pg_temp.verify_expect_error(format('SELECT public.pickup_issue_verification_token(%L::uuid)',st),'Approved station owner required');
  PERFORM public.pickup_submit_application(st);
  PERFORM pg_temp.verify_expect_error(format('SELECT public.pickup_issue_verification_token(%L::uuid)',st),'Approved station owner required');

  PERFORM pg_temp.verify_actor(adm);
  PERFORM public.pickup_admin_review(st,'approve');
  PERFORM pg_temp.verify_expect_error(format('SELECT public.pickup_issue_verification_token(%L::uuid)',st),'Approved station owner required');
  PERFORM pg_temp.verify_actor(other_user);
  PERFORM pg_temp.verify_expect_error(format('SELECT public.pickup_issue_verification_token(%L::uuid)',st),'Approved station owner required');
  PERFORM pg_temp.verify_actor(own);
  token:=public.pickup_issue_verification_token(st);
  IF token IS NULL OR token !~ '^[a-f0-9]{32}$' THEN RAISE EXCEPTION 'Invalid verification token'; END IF;
  IF token IS DISTINCT FROM public.pickup_issue_verification_token(st) THEN RAISE EXCEPTION 'Reprint changed token'; END IF;
  PERFORM pg_temp.verify_expect_error('SELECT * FROM public.pickup_station_verification_tokens','permission denied');
  invite:=public.pickup_create_member_invite(st,'Test Manager','manager');
  PERFORM pg_temp.verify_actor(mgr);
  PERFORM public.pickup_accept_invite(invite->>'invitation_token');
  PERFORM pg_temp.verify_actor(own);
  PERFORM public.pickup_manage_member((invite->>'member_id')::uuid,'approve');
  PERFORM pg_temp.verify_actor(mgr);
  PERFORM pg_temp.verify_expect_error(format('SELECT public.pickup_issue_verification_token(%L::uuid)',st),'Approved station owner required');

  PERFORM pg_temp.verify_actor(NULL);
  PERFORM pg_temp.verify_expect_error('SELECT * FROM public.pickup_station_verification_tokens','permission denied');
  PERFORM pg_temp.verify_expect_error('SELECT * FROM public.pickup_stations','permission denied');
  PERFORM pg_temp.verify_expect_error(format('SELECT public.pickup_issue_verification_token(%L::uuid)',st),'permission denied');
  result:=public.pickup_verify_public_station(token);
  IF result IS DISTINCT FROM jsonb_build_object(
    'verified',true,'station_code',code,'business_name','Rollback Verification Test',
    'region','Ashanti','district','Kumasi','town','Adum',
    'public_address','Test address','ghanapost_gps',NULL
  ) THEN RAISE EXCEPTION 'Unexpected public response: %',result; END IF;
  IF public.pickup_verify_public_station(NULL) IS DISTINCT FROM '{"verified":false}'::jsonb
     OR public.pickup_verify_public_station(code) IS DISTINCT FROM '{"verified":false}'::jsonb
     OR public.pickup_verify_public_station(repeat('0',32)) IS DISTINCT FROM '{"verified":false}'::jsonb
     OR public.pickup_verify_public_station(repeat('a',1000)) IS DISTINCT FROM '{"verified":false}'::jsonb
  THEN RAISE EXCEPTION 'Invalid token handling failed'; END IF;

  PERFORM pg_temp.verify_actor(adm);
  PERFORM public.pickup_admin_review(st,'suspend','Verification test suspension');
  PERFORM pg_temp.verify_actor(NULL);
  IF public.pickup_verify_public_station(token) IS DISTINCT FROM '{"verified":false}'::jsonb THEN
    RAISE EXCEPTION 'Suspended station still verifies'; END IF;
  PERFORM pg_temp.verify_actor(own);
  PERFORM pg_temp.verify_expect_error(format('SELECT public.pickup_issue_verification_token(%L::uuid)',st),'Approved station owner required');

  PERFORM pg_temp.verify_actor(adm);
  PERFORM public.pickup_admin_review(st,'reactivate');
  PERFORM pg_temp.verify_actor(own);
  IF token IS DISTINCT FROM public.pickup_issue_verification_token(st) THEN
    RAISE EXCEPTION 'Reactivation changed printed QR token'; END IF;
  PERFORM pg_temp.verify_actor(NULL);
  IF public.pickup_verify_public_station(token) IS DISTINCT FROM result THEN
    RAISE EXCEPTION 'Reactivated station does not verify'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS: owner-only QR issuance, stable tokens, anonymous verification, safe response, suspension and reactivation';
END $$;
ROLLBACK;
