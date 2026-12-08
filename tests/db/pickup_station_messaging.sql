-- Run as privileged SQL editor AFTER applying 0043; all test rows roll back.
BEGIN;
CREATE FUNCTION pg_temp.pickup_chat_actor(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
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
CREATE FUNCTION pg_temp.pickup_chat_expect_error(_sql text,_expected text) RETURNS void LANGUAGE plpgsql AS $$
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
  adm uuid; seller uuid; own uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid();
  mgr uuid:=gen_random_uuid(); agt uuid:=gen_random_uuid();
  st uuid; c uuid; msg uuid; replay uuid; req uuid:=gen_random_uuid();
  invite jsonb; mgr_member uuid; agent_member uuid; n integer; i integer;
  d jsonb:='{"business_name":"Rollback Chat Test","contact_phone":"0200000000","region":"Ashanti","district":"Kumasi","town":"Adum","physical_address":"Test address","opening_hours":{"mon":"08:00-18:00"},"operating_days":["mon"],"collection_services":["parcel_collection"]}';
BEGIN
  SELECT user_id INTO adm FROM public.user_roles WHERE role='admin' LIMIT 1;
  SELECT user_id INTO seller FROM public.seller_profiles WHERE status='approved' AND user_id<>adm AND NOT public.has_role(user_id,'admin') LIMIT 1;
  IF adm IS NULL OR seller IS NULL THEN RAISE EXCEPTION 'Test requires an admin and separate approved seller'; END IF;

  PERFORM pg_temp.pickup_chat_actor(own);
  st:=public.pickup_save_application(NULL,d);
  PERFORM public.pickup_submit_application(st);
  PERFORM pg_temp.pickup_chat_actor(adm);
  PERFORM public.pickup_admin_review(st,'approve');
  PERFORM public.pickup_set_marketplace_fee_limit(20);

  PERFORM pg_temp.pickup_chat_actor(seller);
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_open_conversation(%L::uuid)',st),'Station listing is unavailable');

  PERFORM pg_temp.pickup_chat_actor(own);
  PERFORM public.pickup_publish_listing(st,'0200000001',3,5,8);
  invite:=public.pickup_create_member_invite(st,'Test Manager','manager');
  mgr_member:=(invite->>'member_id')::uuid;
  PERFORM pg_temp.pickup_chat_actor(mgr);
  PERFORM public.pickup_accept_invite(invite->>'invitation_token');
  PERFORM pg_temp.pickup_chat_actor(own);
  PERFORM public.pickup_manage_member(mgr_member,'approve');
  invite:=public.pickup_create_member_invite(st,'Test Agent','collection_agent');
  agent_member:=(invite->>'member_id')::uuid;
  PERFORM pg_temp.pickup_chat_actor(agt);
  PERFORM public.pickup_accept_invite(invite->>'invitation_token');
  PERFORM pg_temp.pickup_chat_actor(own);
  PERFORM public.pickup_manage_member(agent_member,'approve');

  PERFORM pg_temp.pickup_chat_actor(NULL);
  PERFORM pg_temp.pickup_chat_expect_error('SELECT * FROM public.pickup_messages','permission denied');
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_open_conversation(%L::uuid)',st),'permission denied');

  PERFORM pg_temp.pickup_chat_actor(stranger);
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_open_conversation(%L::uuid)',st),'Approved seller required');

  PERFORM pg_temp.pickup_chat_actor(seller);
  c:=public.pickup_open_conversation(st);
  IF c IS DISTINCT FROM public.pickup_open_conversation(st) THEN RAISE EXCEPTION 'Duplicate conversation created'; END IF;
  IF EXISTS(SELECT 1 FROM public.seller_pickup_partnerships WHERE station_id=st AND seller_id=seller) THEN
    RAISE EXCEPTION 'Opening chat unexpectedly creates partnership'; END IF;
  msg:=public.pickup_send_message(c,req,'What are your opening hours?');
  replay:=public.pickup_send_message(c,req,'What are your opening hours?');
  IF msg IS DISTINCT FROM replay THEN RAISE EXCEPTION 'Message retry is not idempotent'; END IF;
  SELECT count(*) INTO n FROM public.pickup_messages WHERE conversation_id=c;
  IF n<>1 THEN RAISE EXCEPTION 'Message retry created duplicates'; END IF;
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_send_message(%L::uuid,%L::uuid,''Changed message'')',c,req),'Message request ID already used');
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_send_message(%L::uuid,gen_random_uuid(),'' '')',c),'Message must contain');
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_send_message(%L::uuid,gen_random_uuid(),repeat(''a'',2001))',c),'Message must contain');
  PERFORM pg_temp.pickup_chat_expect_error(format('UPDATE public.pickup_messages SET body=''edited'' WHERE id=%L::uuid',msg),'permission denied');

  PERFORM pg_temp.pickup_chat_actor(stranger);
  IF EXISTS(SELECT 1 FROM public.pickup_conversations WHERE id=c) OR EXISTS(SELECT 1 FROM public.pickup_messages WHERE conversation_id=c) THEN
    RAISE EXCEPTION 'Unrelated user can read private chat'; END IF;
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_send_message(%L::uuid,gen_random_uuid(),''Unauthorized'')',c),'Conversation unavailable');

  PERFORM pg_temp.pickup_chat_actor(adm);
  IF EXISTS(SELECT 1 FROM public.pickup_conversations WHERE id=c) THEN RAISE EXCEPTION 'Admin has unrestricted private chat access'; END IF;

  PERFORM pg_temp.pickup_chat_actor(agt);
  IF EXISTS(SELECT 1 FROM public.pickup_messages WHERE conversation_id=c) THEN RAISE EXCEPTION 'Collection agent sees commercial conversation'; END IF;
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_send_message(%L::uuid,gen_random_uuid(),''Agent message'')',c),'Conversation unavailable');

  PERFORM pg_temp.pickup_chat_actor(mgr);
  IF NOT EXISTS(SELECT 1 FROM public.pickup_messages WHERE id=msg) THEN RAISE EXCEPTION 'Active manager cannot read chat'; END IF;
  PERFORM public.pickup_send_message(c,gen_random_uuid(),'Monday, 8am to 6pm');

  PERFORM pg_temp.pickup_chat_actor(own);
  PERFORM public.pickup_manage_member(mgr_member,'revoke');
  PERFORM pg_temp.pickup_chat_actor(mgr);
  IF EXISTS(SELECT 1 FROM public.pickup_messages WHERE conversation_id=c) THEN RAISE EXCEPTION 'Revoked manager retains access'; END IF;
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_send_message(%L::uuid,gen_random_uuid(),''Revoked manager'')',c),'Conversation unavailable');

  PERFORM pg_temp.pickup_chat_actor(own);
  PERFORM public.pickup_set_conversation_closed(c,true);
  PERFORM pg_temp.pickup_chat_actor(seller);
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_send_message(%L::uuid,gen_random_uuid(),''Closed thread'')',c),'Conversation is closed');
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_set_conversation_closed(%L::uuid,false)',c),'Station owner or manager required');

  PERFORM pg_temp.pickup_chat_actor(own);
  PERFORM public.pickup_set_conversation_closed(c,false);
  PERFORM public.pickup_pause_listing(st);
  PERFORM pg_temp.pickup_chat_actor(seller);
  IF c IS DISTINCT FROM public.pickup_open_conversation(st) THEN RAISE EXCEPTION 'Existing chat not preserved when listing paused'; END IF;
  -- A maximum of twenty messages per side per thread in a rolling minute.
  FOR i IN 1..19 LOOP
    PERFORM public.pickup_send_message(c,gen_random_uuid(),'Rate limit test');
  END LOOP;
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_send_message(%L::uuid,gen_random_uuid(),''Over limit'')',c),'Message rate limit reached');

  PERFORM pg_temp.pickup_chat_actor(adm);
  PERFORM public.pickup_admin_review(st,'suspend','Chat test suspension');
  PERFORM pg_temp.pickup_chat_actor(seller);
  IF EXISTS(SELECT 1 FROM public.pickup_messages WHERE conversation_id=c) THEN RAISE EXCEPTION 'Suspended station chat remains readable'; END IF;
  PERFORM pg_temp.pickup_chat_expect_error(format('SELECT public.pickup_send_message(%L::uuid,gen_random_uuid(),''Suspended'')',c),'Conversation unavailable');
  PERFORM pg_temp.pickup_chat_actor(own);
  IF EXISTS(SELECT 1 FROM public.pickup_messages WHERE conversation_id=c) THEN RAISE EXCEPTION 'Suspended owner retains operational chat access'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS: private pre-partnership messaging, roles, revocation, closure, idempotency, rate limits and suspension';
END $$;
ROLLBACK;
