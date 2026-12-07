CREATE OR REPLACE FUNCTION pg_temp.act(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RESET ROLE;
  IF _uid IS NULL THEN PERFORM set_config('request.jwt.claims','{"role":"anon"}',true); EXECUTE 'SET LOCAL ROLE anon';
  ELSE PERFORM set_config('request.jwt.claims',json_build_object('sub',_uid,'role','authenticated')::text,true); EXECUTE 'SET LOCAL ROLE authenticated'; END IF;
END $$;
DO $$
DECLARE
  adm uuid:='0e4ab27b-d018-41e3-b384-9875a24a25d2';
  sel uuid:=gen_random_uuid(); sel2 uuid:=gen_random_uuid(); own uuid:=gen_random_uuid(); own2 uuid:=gen_random_uuid();
  mgr uuid:=gen_random_uuid(); agt uuid:=gen_random_uuid(); rnd uuid:=gen_random_uuid(); agt2 uuid:=gen_random_uuid();
  st uuid; st2 uuid; inv jsonb; inv2 jsonb; mm uuid; ma uuid; pid uuid; pid2 uuid; n int; r text:=''; t text; j jsonb;
  d jsonb:='{"business_name":"Test Station","contact_phone":"0257000000","region":"Ashanti","district":"Kumasi","town":"Adum","physical_address":"Test St","opening_hours":{"mon":"08:00-18:00"},"operating_days":["mon"],"collection_services":["parcel_collection"]}';
BEGIN
  -- isolated test sellers (rolled back)
  PERFORM set_config('request.jwt.claims',json_build_object('sub',adm,'role','authenticated')::text,true);
  SET LOCAL session_replication_role = replica; INSERT INTO public.seller_profiles(user_id,shop_name,status) VALUES (sel,'T Shop','approved'),(sel2,'T Shop2','approved'); SET LOCAL session_replication_role = origin;

  PERFORM pg_temp.act(NULL);
  BEGIN PERFORM count(*) FROM public.pickup_stations; r:=r||E'FAIL 01 anon read stations\n'; EXCEPTION WHEN insufficient_privilege THEN r:=r||E'PASS 01 anon cannot read stations\n'; END;
  BEGIN PERFORM count(*) FROM public.pickup_station_members; r:=r||E'FAIL 02\n'; EXCEPTION WHEN insufficient_privilege THEN r:=r||E'PASS 02 anon cannot read members\n'; END;
  BEGIN PERFORM count(*) FROM public.seller_pickup_partnerships; r:=r||E'FAIL 03\n'; EXCEPTION WHEN insufficient_privilege THEN r:=r||E'PASS 03 anon cannot read partnerships\n'; END;
  BEGIN PERFORM count(*) FROM public.pickup_settings; r:=r||E'FAIL 04\n'; EXCEPTION WHEN insufficient_privilege THEN r:=r||E'PASS 04 anon cannot read settings\n'; END;
  BEGIN PERFORM count(*) FROM public.pickup_station_admin_log; r:=r||E'FAIL 05\n'; EXCEPTION WHEN insufficient_privilege THEN r:=r||E'PASS 05 anon cannot read log\n'; END;
  BEGIN PERFORM public.pickup_save_application(NULL,d); r:=r||E'FAIL 06\n'; EXCEPTION WHEN insufficient_privilege THEN r:=r||E'PASS 06 anon cannot call RPCs\n'; END;
  BEGIN PERFORM * FROM public.pickup_discover_stations(NULL); r:=r||E'FAIL 07\n'; EXCEPTION WHEN insufficient_privilege THEN r:=r||E'PASS 07 [new] anon cannot call discovery\n'; END;

  PERFORM pg_temp.act(own);
  st:=public.pickup_save_application(NULL,d); r:=r||E'PASS 08 owner created draft\n';
  BEGIN PERFORM public.pickup_save_application(NULL,d); r:=r||E'FAIL 09\n'; EXCEPTION WHEN unique_violation THEN r:=r||E'PASS 09 duplicate open application blocked\n'; END;
  BEGIN UPDATE public.pickup_stations SET status='approved' WHERE id=st; r:=r||E'FAIL 10\n'; EXCEPTION WHEN insufficient_privilege THEN r:=r||E'PASS 10 owner cannot self-approve via direct write\n'; END;
  BEGIN INSERT INTO public.pickup_station_members(station_id,display_name,role,status) VALUES (st,'x','owner','active'); r:=r||E'FAIL 11\n'; EXCEPTION WHEN insufficient_privilege THEN r:=r||E'PASS 11 direct member insert denied\n'; END;
  BEGIN UPDATE public.pickup_settings SET handling_fee=1; r:=r||E'FAIL 12\n'; EXCEPTION WHEN insufficient_privilege THEN r:=r||E'PASS 12 direct settings write denied\n'; END;
  BEGIN PERFORM public.pickup_save_application(NULL, d||'{"contact_phone":"12"}'); r:=r||E'FAIL 13\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 13 invalid phone rejected\n'; END;
  BEGIN PERFORM public.pickup_save_application(st, d||'{"town":"A"}'); r:=r||E'FAIL 14\n'; EXCEPTION WHEN check_violation THEN r:=r||E'PASS 14 [new] too-short town rejected\n'; END;
  BEGIN PERFORM public.pickup_save_application(st, d||'{"opening_hours":[1]}'); r:=r||E'FAIL 15\n'; EXCEPTION WHEN check_violation THEN r:=r||E'PASS 15 [new] non-object opening hours rejected\n'; END;
  PERFORM public.pickup_save_application(st, d||'{"opening_hours":{}}');
  BEGIN PERFORM public.pickup_submit_application(st); r:=r||E'FAIL 16\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 16 [new] submit without opening hours rejected\n'; END;
  PERFORM public.pickup_save_application(st, d);

  PERFORM pg_temp.act(rnd);
  BEGIN PERFORM public.pickup_submit_application(st); r:=r||E'FAIL 17\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 17 stranger cannot submit\n'; END;
  SELECT count(*) INTO n FROM public.pickup_stations WHERE id=st; r:=r||CASE WHEN n=0 THEN E'PASS 18 stranger cannot see draft\n' ELSE E'FAIL 18\n' END;

  PERFORM pg_temp.act(own);
  PERFORM public.pickup_submit_application(st); r:=r||E'PASS 19 owner submitted\n';
  BEGIN PERFORM public.pickup_submit_application(st); r:=r||E'FAIL 20\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 20 [new] resubmit of pending blocked\n'; END;
  SELECT count(*) INTO n FROM public.pickup_station_admin_log WHERE station_id=st AND action='submitted'; r:=r||CASE WHEN n=1 THEN E'PASS 21 [new] exactly one submission log\n' ELSE E'FAIL 21 logs='||n||E'\n' END;
  BEGIN PERFORM public.pickup_save_application(st,d); r:=r||E'FAIL 22\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 22 pending app not editable\n'; END;
  BEGIN PERFORM public.pickup_admin_review(st,'approve'); r:=r||E'FAIL 23\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 23 non-admin cannot approve\n'; END;
  BEGIN PERFORM public.pickup_update_settings('{"handling_fee":5}'); r:=r||E'FAIL 24\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 24 non-admin cannot update settings\n'; END;
  SELECT count(*) INTO n FROM public.pickup_settings; r:=r||CASE WHEN n=0 THEN E'PASS 25 [new] non-admin cannot read settings\n' ELSE E'FAIL 25\n' END;

  PERFORM pg_temp.act(adm);
  BEGIN PERFORM public.pickup_admin_review(st,'reject','x'); r:=r||E'FAIL 26\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 26 reject needs reason\n'; END;
  BEGIN PERFORM public.pickup_admin_review(st,'suspend','Valid reason'); r:=r||E'FAIL 27\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 27 [new] cannot suspend pending application\n'; END;
  BEGIN PERFORM public.pickup_admin_review(st,'reactivate'); r:=r||E'FAIL 28\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 28 cannot reactivate non-suspended\n'; END;
  PERFORM public.pickup_admin_review(st,'approve'); r:=r||E'PASS 29 admin approved\n';
  BEGIN PERFORM public.pickup_admin_review(st,'reject','Valid reason'); r:=r||E'FAIL 30\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 30 [new] cannot reject approved station\n'; END;
  SELECT count(*) INTO n FROM public.pickup_settings; r:=r||CASE WHEN n=1 THEN E'PASS 31 [new] admin reads settings\n' ELSE E'FAIL 31\n' END;
  PERFORM public.pickup_update_settings('{"handling_fee":3}'); r:=r||E'PASS 32 admin updated settings\n';
  BEGIN UPDATE public.pickup_station_admin_log SET reason='x'; r:=r||E'FAIL 33\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 33 log not editable by admin\n'; END;
  RESET ROLE;
  BEGIN UPDATE public.pickup_station_admin_log SET reason='x' WHERE station_id=st; r:=r||E'FAIL 34\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 34 log immutable for db owner (update)\n'; END;
  BEGIN DELETE FROM public.pickup_station_admin_log WHERE station_id=st; r:=r||E'FAIL 35\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 35 log immutable for db owner (delete)\n'; END;
  BEGIN TRUNCATE public.pickup_station_admin_log; r:=r||E'FAIL 36\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 36 [new] log cannot be truncated\n'; END;
  BEGIN UPDATE public.pickup_stations SET owner_user_id=rnd WHERE id=st; r:=r||E'FAIL 37\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 37 owner/code immutable\n'; END;
  BEGIN UPDATE public.pickup_stations SET status='draft' WHERE id=st; r:=r||E'FAIL 38\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 38 invalid status change blocked\n'; END;

  PERFORM pg_temp.act(own);
  inv:=public.pickup_create_member_invite(st,'Manager One','manager'); r:=r||E'PASS 39 owner invited manager\n';
  BEGIN PERFORM public.pickup_create_member_invite(st,'Owner Two','owner'); r:=r||E'FAIL 40\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 40 cannot invite owner\n'; END;
  BEGIN PERFORM invitation_hash FROM public.pickup_station_members WHERE station_id=st; r:=r||E'FAIL 41\n'; EXCEPTION WHEN insufficient_privilege THEN r:=r||E'PASS 41 [new] invitation hash column hidden\n'; END;
  PERFORM pg_temp.act(mgr);
  j:=public.pickup_accept_invite(inv->>'invitation_token'); mm:=(j->>'member_id')::uuid; r:=r||E'PASS 42 manager accepted (pending)\n';
  BEGIN PERFORM public.pickup_accept_invite(inv->>'invitation_token'); r:=r||E'FAIL 43\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 43 invitation reuse blocked\n'; END;
  BEGIN PERFORM public.pickup_create_member_invite(st,'Agent X','collection_agent'); r:=r||E'FAIL 44\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 44 pending manager cannot invite\n'; END;
  PERFORM pg_temp.act(own);
  PERFORM public.pickup_manage_member(mm,'approve'); r:=r||E'PASS 45 owner approved manager\n';
  PERFORM pg_temp.act(mgr);
  BEGIN PERFORM public.pickup_create_member_invite(st,'Mgr Two','manager'); r:=r||E'FAIL 46\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 46 manager cannot invite manager\n'; END;
  inv2:=public.pickup_create_member_invite(st,'Agent One','collection_agent'); r:=r||E'PASS 47 manager invited agent\n';
  BEGIN PERFORM public.pickup_manage_member(mm,'suspend'); r:=r||E'FAIL 48\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 48 cannot manage own membership\n'; END;
  PERFORM pg_temp.act(agt);
  j:=public.pickup_accept_invite(inv2->>'invitation_token'); ma:=(j->>'member_id')::uuid;
  PERFORM pg_temp.act(mgr); PERFORM public.pickup_manage_member(ma,'approve'); r:=r||E'PASS 49 manager approved agent\n';
  PERFORM pg_temp.act(agt);
  SELECT count(*) INTO n FROM public.pickup_station_members WHERE station_id=st; r:=r||CASE WHEN n=1 THEN E'PASS 50 agent sees only own membership\n' ELSE E'FAIL 50 n='||n||E'\n' END;
  BEGIN PERFORM public.pickup_create_member_invite(st,'Agent Z','collection_agent'); r:=r||E'FAIL 51\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 51 agent cannot invite\n'; END;

  -- second station, cross-station
  PERFORM pg_temp.act(own2); st2:=public.pickup_save_application(NULL,d||'{"business_name":"Other Station","contact_phone":"0244000000"}'); PERFORM public.pickup_submit_application(st2);
  PERFORM pg_temp.act(adm); PERFORM public.pickup_admin_review(st2,'approve');
  PERFORM pg_temp.act(own);
  BEGIN PERFORM public.pickup_create_member_invite(st2,'Hijack','manager'); r:=r||E'FAIL 52\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 52 cross-station invite blocked\n'; END;
  SELECT count(*) INTO n FROM public.pickup_stations WHERE id=st2; r:=r||CASE WHEN n=0 THEN E'PASS 53 cross-station read blocked\n' ELSE E'FAIL 53\n' END;
  PERFORM pg_temp.act(mgr);
  BEGIN PERFORM public.pickup_manage_member((SELECT id FROM public.pickup_station_members WHERE station_id=st2 LIMIT 1),'revoke'); r:=r||E'FAIL 54\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 54 cross-station member management blocked\n'; END;

  -- partnerships
  PERFORM pg_temp.act(rnd);
  BEGIN PERFORM public.pickup_request_partnership(st); r:=r||E'FAIL 55\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 55 non-seller cannot request partnership\n'; END;
  BEGIN PERFORM * FROM public.pickup_discover_stations(NULL); r:=r||E'FAIL 56\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 56 [new] non-seller cannot use discovery\n'; END;
  PERFORM pg_temp.act(sel);
  SELECT count(*) INTO n FROM public.pickup_discover_stations(NULL) x WHERE x.business_name IN ('Test Station','Other Station'); r:=r||CASE WHEN n=2 THEN E'PASS 57 [new] seller discovers approved stations\n' ELSE E'FAIL 57 n='||n||E'\n' END;
  SELECT string_agg(column_name,',') INTO t FROM (SELECT unnest(ARRAY(SELECT jsonb_object_keys(to_jsonb(x)) FROM public.pickup_discover_stations(NULL) x LIMIT 1)) column_name) q;
  r:=r||CASE WHEN t !~ '(owner|phone|email|hash|reason|approved_by|latitude|id,)' THEN E'PASS 58 [new] discovery returns no private fields ('||t||E')\n' ELSE E'FAIL 58 '||t||E'\n' END;
  pid:=public.pickup_request_partnership(st); r:=r||E'PASS 59 approved seller requested partnership\n';
  BEGIN PERFORM public.pickup_request_partnership(st); r:=r||E'FAIL 60\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 60 duplicate partnership blocked\n'; END;
  BEGIN PERFORM public.pickup_decide_partnership(pid,'accept'); r:=r||E'FAIL 61\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 61 seller cannot self-accept\n'; END;
  PERFORM pg_temp.act(agt);
  BEGIN PERFORM public.pickup_decide_partnership(pid,'accept'); r:=r||E'FAIL 62\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 62 agent cannot accept partnership\n'; END;
  PERFORM pg_temp.act(own2);
  BEGIN PERFORM public.pickup_decide_partnership(pid,'accept'); r:=r||E'FAIL 63\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 63 other station owner cannot accept\n'; END;
  PERFORM pg_temp.act(mgr); PERFORM public.pickup_decide_partnership(pid,'accept'); r:=r||E'PASS 64 manager accepted partnership\n';
  PERFORM pg_temp.act(sel2); pid2:=public.pickup_request_partnership(st);
  -- seller loses approval before acceptance
  RESET ROLE; PERFORM set_config('request.jwt.claims',json_build_object('sub',adm,'role','authenticated')::text,true);
  SET LOCAL session_replication_role = replica; UPDATE public.seller_profiles SET status='suspended' WHERE user_id=sel2; SET LOCAL session_replication_role = origin;
  PERFORM pg_temp.act(own);
  BEGIN PERFORM public.pickup_decide_partnership(pid2,'accept'); r:=r||E'FAIL 65\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 65 [new] cannot activate partnership for unapproved seller\n'; END;
  PERFORM pg_temp.act(sel2);
  BEGIN PERFORM public.pickup_request_partnership(st2); r:=r||E'FAIL 66\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 66 [new] unapproved seller cannot request\n'; END;

  -- suspension effects
  PERFORM pg_temp.act(own); inv:=public.pickup_create_member_invite(st,'Late Agent','collection_agent');
  PERFORM pg_temp.act(adm); PERFORM public.pickup_admin_review(st,'suspend','Compliance review'); r:=r||E'PASS 67 admin suspended station\n';
  SELECT status INTO t FROM public.seller_pickup_partnerships WHERE id=pid; r:=r||CASE WHEN t='suspended' THEN E'PASS 68 active partnership suspended\n' ELSE E'FAIL 68 '||t||E'\n' END;
  SELECT status INTO t FROM public.seller_pickup_partnerships WHERE id=pid2; r:=r||CASE WHEN t='terminated' THEN E'PASS 69 pending request cancelled\n' ELSE E'FAIL 69 '||t||E'\n' END;
  PERFORM pg_temp.act(own);
  SELECT suspension_reason INTO t FROM public.pickup_stations WHERE id=st; r:=r||CASE WHEN t='Compliance review' THEN E'PASS 70 [new] owner still sees suspension reason\n' ELSE E'FAIL 70\n' END;
  SELECT count(*) INTO n FROM public.pickup_station_admin_log WHERE station_id=st; r:=r||CASE WHEN n>=3 THEN E'PASS 71 owner sees history\n' ELSE E'FAIL 71\n' END;
  BEGIN PERFORM public.pickup_create_member_invite(st,'New','collection_agent'); r:=r||E'FAIL 72\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 72 suspended station cannot invite\n'; END;
  BEGIN PERFORM public.pickup_decide_partnership(pid,'resume'); r:=r||E'FAIL 73\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 73 [new] suspended station cannot resume partnership\n'; END;
  BEGIN PERFORM public.pickup_manage_member(ma,'suspend'); r:=r||E'PASS 74 [new] owner can still suspend staff on suspended station (safety)\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'FAIL 74 '||SQLERRM||E'\n'; END;
  BEGIN PERFORM public.pickup_manage_member(ma,'restore'); r:=r||E'FAIL 75\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 75 [new] cannot restore staff on suspended station\n'; END;
  PERFORM pg_temp.act(agt2);
  BEGIN PERFORM public.pickup_accept_invite(inv->>'invitation_token'); r:=r||E'FAIL 76\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 76 [new] invite cannot be accepted on suspended station\n'; END;
  PERFORM pg_temp.act(mgr);
  BEGIN PERFORM public.pickup_create_member_invite(st,'Mgr invite','collection_agent'); r:=r||E'FAIL 77\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 77 [new] manager of suspended station cannot operate\n'; END;
  SELECT count(*) INTO n FROM public.pickup_station_members WHERE station_id=st AND status='invited'; r:=r||CASE WHEN n=0 THEN E'PASS 78 [new] open invites revoked on suspension\n' ELSE E'FAIL 78\n' END;
  PERFORM pg_temp.act(sel);
  SELECT count(*) INTO n FROM public.pickup_discover_stations(NULL) x WHERE x.business_name='Test Station'; r:=r||CASE WHEN n=0 THEN E'PASS 79 [new] suspended station hidden from discovery\n' ELSE E'FAIL 79\n' END;
  BEGIN PERFORM public.pickup_request_partnership(st); r:=r||E'FAIL 80\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 80 cannot request with suspended station\n'; END;

  -- reactivate, re-invite revoked employee
  PERFORM pg_temp.act(adm); PERFORM public.pickup_admin_review(st,'reactivate');
  PERFORM pg_temp.act(own); PERFORM public.pickup_manage_member(ma,'revoke');
  inv:=public.pickup_create_member_invite(st,'Agent One Again','collection_agent');
  PERFORM pg_temp.act(agt); j:=public.pickup_accept_invite(inv->>'invitation_token');
  r:=r||CASE WHEN (j->>'member_id')::uuid=ma AND j->>'status'='pending' THEN E'PASS 81 [new] revoked employee re-invited into same row as pending\n' ELSE E'FAIL 81 '||j::text||E'\n' END;
  SELECT count(*) INTO n FROM public.pickup_station_members WHERE station_id=st AND user_id=agt; r:=r||CASE WHEN n=1 THEN E'PASS 82 [new] no duplicate membership\n' ELSE E'FAIL 82\n' END;
  BEGIN PERFORM public.pickup_create_member_invite(st,'x','collection_agent'); r:=r||E'FAIL 83\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 83 [new] re-invited employee not active until approved\n'; END;
  PERFORM pg_temp.act(own); inv:=public.pickup_create_member_invite(st,'Dup','manager');
  PERFORM pg_temp.act(mgr);
  BEGIN PERFORM public.pickup_accept_invite(inv->>'invitation_token'); r:=r||E'FAIL 84\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 84 [new] active member cannot accept second invite\n'; END;
  SELECT status INTO t FROM public.seller_pickup_partnerships WHERE id=pid; r:=r||CASE WHEN t='suspended' THEN E'PASS 85 partnerships stay suspended after reactivation\n' ELSE E'FAIL 85\n' END;
  PERFORM public.pickup_decide_partnership(pid,'resume'); r:=r||E'PASS 86 manager resumed partnership after reactivation\n';

  -- sequential race simulation: invite issued, station suspended, then accept
  PERFORM pg_temp.act(own); inv:=public.pickup_create_member_invite(st,'Race','collection_agent');
  PERFORM pg_temp.act(adm); PERFORM public.pickup_admin_review(st,'suspend','Race window test');
  PERFORM pg_temp.act(agt2);
  BEGIN PERFORM public.pickup_accept_invite(inv->>'invitation_token'); r:=r||E'FAIL 87\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 87 [new] accept after suspension fails\n'; END;
  RESET ROLE;
  BEGIN UPDATE public.seller_pickup_partnerships SET status='active' WHERE id=pid; r:=r||E'FAIL 88\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 88 [new] trigger blocks activation on suspended station even for db owner\n'; END;
  BEGIN UPDATE public.pickup_station_members SET status='active' WHERE id=ma; r:=r||E'FAIL 89\n'; EXCEPTION WHEN OTHERS THEN r:=r||E'PASS 89 [new] trigger blocks member activation on suspended station\n'; END;

  RAISE EXCEPTION E'RESULTS(rolled back)\n%', r;
END $$;
