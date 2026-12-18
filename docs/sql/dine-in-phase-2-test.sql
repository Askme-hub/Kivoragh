-- Run the entire script after Phase 2 migration. Everything rolls back.
BEGIN;
DO $$
DECLARE seller uuid; DECLARE other_user uuid; DECLARE shop_slug text;
BEGIN
 SELECT s.user_id,s.slug INTO seller,shop_slug FROM public.seller_profiles s
 WHERE s.status='approved' AND s.slug IS NOT NULL AND btrim(s.slug)<>''
 AND (SELECT count(*) FROM public.dine_in_tables t WHERE t.seller_id=s.user_id)<200 LIMIT 1;
 IF seller IS NULL THEN RAISE EXCEPTION 'Approved test seller required'; END IF;
 SELECT id INTO other_user FROM auth.users WHERE id<>seller LIMIT 1;
 IF other_user IS NULL THEN RAISE EXCEPTION 'Second test account required'; END IF;
 INSERT INTO public.food_seller_settings(seller_id,is_food_seller,accepting_orders) VALUES(seller,true,false)
 ON CONFLICT(seller_id) DO UPDATE SET is_food_seller=true,accepting_orders=false;
 PERFORM set_config('dine_test.owner',seller::text,true);
 PERFORM set_config('dine_test.other',other_user::text,true);
 PERFORM set_config('dine_test.slug',shop_slug,true);
 PERFORM set_config('dine_test.secret',gen_random_uuid()::text,true);
 PERFORM set_config('dine_test.second',gen_random_uuid()::text,true);
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid; DECLARE tok uuid; DECLARE code text;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('dine_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('dine_test.owner'),'role','authenticated')::text,true);
 PERFORM public.dine_in_save_services(true,true);
 tid:=public.dine_in_save_table(NULL,'CHECKIN-TEST-'||left(gen_random_uuid()::text,8),'outdoor','Test',true);
 SELECT qr_token INTO tok FROM public.dine_in_tables WHERE id=tid;
 code:=public.dine_in_issue_checkin(tid);
 IF code !~ '^[A-F0-9]{12}$' THEN RAISE EXCEPTION 'Invalid code'; END IF;
 PERFORM set_config('dine_test.table',tid::text,true);
 PERFORM set_config('dine_test.token',tok::text,true);
 PERFORM set_config('dine_test.code',code,true);
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
DECLARE tok uuid:=current_setting('dine_test.token')::uuid;
DECLARE sl text:=current_setting('dine_test.slug');
DECLARE code text:=current_setting('dine_test.code');
DECLARE sec uuid:=current_setting('dine_test.secret')::uuid;
DECLARE other_sec uuid:=current_setting('dine_test.second')::uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF public.dine_in_guest_checkin(tok,sl,sec) IS NOT NULL THEN RAISE EXCEPTION 'QR alone authorized'; END IF;
 IF public.dine_in_join_checkin(tok,'wrong-shop',code,sec) THEN RAISE EXCEPTION 'Wrong shop accepted'; END IF;
 IF public.dine_in_join_checkin(tok,sl,CASE WHEN code='AAAAAAAAAAAA' THEN 'BBBBBBBBBBBB' ELSE 'AAAAAAAAAAAA' END,sec) THEN RAISE EXCEPTION 'Wrong code accepted'; END IF;
 IF NOT public.dine_in_join_checkin(tok,sl,code,sec) THEN RAISE EXCEPTION 'Valid code rejected'; END IF;
 IF NOT public.dine_in_join_checkin(tok,sl,code,sec) THEN RAISE EXCEPTION 'Retry failed'; END IF;
 IF public.dine_in_join_checkin(tok,sl,code,other_sec) THEN RAISE EXCEPTION 'Code reused'; END IF;
 IF public.dine_in_guest_checkin(tok,sl,sec) IS NULL OR public.dine_in_guest_checkin(tok,sl,other_sec) IS NOT NULL THEN RAISE EXCEPTION 'Guest isolation failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid:=current_setting('dine_test.table')::uuid; DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('dine_test.other'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('dine_test.other'),'role','authenticated')::text,true);
 IF EXISTS(SELECT 1 FROM public.dine_in_owner_checkins() c WHERE c.table_id=tid) THEN RAISE EXCEPTION 'Other seller saw guest'; END IF;
 BEGIN PERFORM public.dine_in_end_checkin(tid); EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Other seller ended guest'; END IF;
 denied:=false;
 BEGIN PERFORM public.dine_in_issue_checkin(tid); EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Other seller issued code'; END IF;
 PERFORM set_config('request.jwt.claim.sub',current_setting('dine_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('dine_test.owner'),'role','authenticated')::text,true);
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_owner_checkins() c WHERE c.table_id=tid AND c.state='checked_in') THEN RAISE EXCEPTION 'Owner cannot see guest'; END IF;
 denied:=false;
 BEGIN PERFORM public.dine_in_issue_checkin(tid); EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Live guest replaced'; END IF;
 PERFORM public.dine_in_end_checkin(tid);
 IF public.dine_in_guest_checkin(current_setting('dine_test.token')::uuid,current_setting('dine_test.slug'),current_setting('dine_test.secret')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'Ended guest active'; END IF;
 PERFORM set_config('dine_test.code',public.dine_in_issue_checkin(tid),true);
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
DECLARE wrong text:=CASE WHEN current_setting('dine_test.code')='AAAAAAAAAAAA' THEN 'BBBBBBBBBBBB' ELSE 'AAAAAAAAAAAA' END;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 FOR i IN 1..8 LOOP
  IF public.dine_in_join_checkin(current_setting('dine_test.token')::uuid,current_setting('dine_test.slug'),wrong,current_setting('dine_test.secret')::uuid) THEN RAISE EXCEPTION 'Wrong guess accepted'; END IF;
 END LOOP;
 IF public.dine_in_join_checkin(current_setting('dine_test.token')::uuid,current_setting('dine_test.slug'),current_setting('dine_test.code'),current_setting('dine_test.secret')::uuid) THEN RAISE EXCEPTION 'Guess limit failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid:=current_setting('dine_test.table')::uuid;
DECLARE code text;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('dine_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('dine_test.owner'),'role','authenticated')::text,true);
 code:=public.dine_in_issue_checkin(tid);
 IF NOT public.dine_in_join_checkin(current_setting('dine_test.token')::uuid,current_setting('dine_test.slug'),code,current_setting('dine_test.secret')::uuid) THEN RAISE EXCEPTION 'Reset failed'; END IF;
 PERFORM public.dine_in_save_services(true,false);
 PERFORM public.dine_in_save_services(true,true);
 IF public.dine_in_guest_checkin(current_setting('dine_test.token')::uuid,current_setting('dine_test.slug'),current_setting('dine_test.secret')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'Area resurrected session'; END IF;
 code:=public.dine_in_issue_checkin(tid);
 PERFORM public.dine_in_rotate_table_code(tid);
 IF public.dine_in_join_checkin(current_setting('dine_test.token')::uuid,current_setting('dine_test.slug'),code,current_setting('dine_test.secret')::uuid) THEN RAISE EXCEPTION 'Rotated QR accepted'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT true AS qr_only_blocked,true AS wrong_code_blocked,true AS single_use,true AS retry_safe,true AS guest_isolated,true AS seller_isolated,true AS session_end_revokes,true AS guess_limit_enforced,true AS area_revoked,true AS qr_rotation_revoked;
