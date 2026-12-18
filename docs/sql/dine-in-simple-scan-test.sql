-- Run the entire script after Phase 2 migration. Everything rolls back.
BEGIN;
DO $$
DECLARE seller uuid; DECLARE other_user uuid; DECLARE shop_slug text;
BEGIN
 SELECT s.user_id,s.slug INTO seller,shop_slug FROM public.seller_profiles s
 WHERE s.status='approved' AND s.slug IS NOT NULL AND btrim(s.slug)<>''
 AND (SELECT count(*) FROM public.dine_in_tables t WHERE t.seller_id=s.user_id)<COALESCE((SELECT a.table_limit FROM public.restaurant_plan_assignments a WHERE a.seller_id=s.user_id),200)
 AND NOT EXISTS(SELECT 1 FROM public.restaurant_plan_assignments a WHERE a.seller_id=s.user_id AND (a.revoked OR a.expires_at<=now())) LIMIT 1;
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
DECLARE tid uuid; DECLARE tok uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('dine_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('dine_test.owner'),'role','authenticated')::text,true);
 PERFORM public.dine_in_save_services(true,true);
 tid:=public.dine_in_save_table(NULL,'SCAN-TEST-'||left(gen_random_uuid()::text,8),'outdoor','Test',true);
 SELECT qr_token INTO tok FROM public.dine_in_tables WHERE id=tid;
 PERFORM set_config('dine_test.table',tid::text,true);
 PERFORM set_config('dine_test.token',tok::text,true);
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF public.dine_in_join_scan(current_setting('dine_test.token')::uuid,current_setting('dine_test.slug'),current_setting('dine_test.secret')::uuid) THEN RAISE EXCEPTION 'Unopened table accepted'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid:=current_setting('dine_test.table')::uuid;DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('dine_test.other'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('dine_test.other'),'role','authenticated')::text,true);
 BEGIN PERFORM public.dine_in_open_scan(tid); EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Other seller opened table'; END IF;
 PERFORM set_config('request.jwt.claim.sub',current_setting('dine_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('dine_test.owner'),'role','authenticated')::text,true);
 IF NOT public.dine_in_open_scan(tid) THEN RAISE EXCEPTION 'Open failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
DECLARE tok uuid:=current_setting('dine_test.token')::uuid;DECLARE sl text:=current_setting('dine_test.slug');DECLARE sec uuid:=current_setting('dine_test.secret')::uuid;DECLARE sec2 uuid:=current_setting('dine_test.second')::uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF public.dine_in_join_scan(tok,'wrong-shop',sec) THEN RAISE EXCEPTION 'Wrong shop accepted'; END IF;
 IF public.dine_in_join_checkin(tok,sl,'AAAAAAAAAAAA',sec) THEN RAISE EXCEPTION 'Legacy code accepted in scan mode'; END IF;
 IF NOT public.dine_in_join_scan(tok,sl,sec) OR NOT public.dine_in_join_scan(tok,sl,sec) THEN RAISE EXCEPTION 'Scan or retry failed'; END IF;
 IF public.dine_in_join_scan(tok,sl,sec2) OR public.dine_in_guest_checkin(tok,sl,sec2) IS NOT NULL THEN RAISE EXCEPTION 'Guest stolen'; END IF;
 IF public.dine_in_guest_checkin(tok,sl,sec) IS NULL THEN RAISE EXCEPTION 'Guest session missing'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid:=current_setting('dine_test.table')::uuid;DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('dine_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('dine_test.owner'),'role','authenticated')::text,true);
 BEGIN PERFORM public.dine_in_open_scan(tid);EXCEPTION WHEN raise_exception THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Active visit replaced';END IF;
 PERFORM public.dine_in_end_checkin(tid);
 IF public.dine_in_guest_checkin(current_setting('dine_test.token')::uuid,current_setting('dine_test.slug'),current_setting('dine_test.secret')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'Ended session active'; END IF;
 PERFORM public.dine_in_open_scan(tid);
END $$;
RESET ROLE;
UPDATE public.dine_in_checkins SET invite_expires=now()-interval '1 second' WHERE table_id=current_setting('dine_test.table')::uuid;
SET LOCAL ROLE anon;
DO $$
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF public.dine_in_join_scan(current_setting('dine_test.token')::uuid,current_setting('dine_test.slug'),current_setting('dine_test.secret')::uuid) THEN RAISE EXCEPTION 'Expired scan accepted'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid:=current_setting('dine_test.table')::uuid;DECLARE tok uuid:=current_setting('dine_test.token')::uuid;DECLARE sl text:=current_setting('dine_test.slug');DECLARE sec uuid:=current_setting('dine_test.secret')::uuid;DECLARE code text;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('dine_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('dine_test.owner'),'role','authenticated')::text,true);
 PERFORM public.dine_in_open_scan(tid);
 code:=public.dine_in_issue_checkin(tid);
 IF public.dine_in_join_scan(tok,sl,sec) THEN RAISE EXCEPTION 'Legacy invite bypassed'; END IF;
 IF NOT public.dine_in_join_checkin(tok,sl,code,sec) THEN RAISE EXCEPTION 'Legacy compatibility failed'; END IF;
 PERFORM public.dine_in_end_checkin(tid);
 PERFORM public.dine_in_open_scan(tid);
 PERFORM public.dine_in_save_services(true,false);
 PERFORM public.dine_in_save_services(true,true);
 IF public.dine_in_join_scan(tok,sl,sec) THEN RAISE EXCEPTION 'Disabled area resurrected invite'; END IF;
 PERFORM public.dine_in_open_scan(tid);
 PERFORM public.dine_in_rotate_table_code(tid);
 IF public.dine_in_join_scan(tok,sl,sec) THEN RAISE EXCEPTION 'Old QR accepted'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT true AS unopened_blocked,true AS seller_isolated,true AS wrong_shop_blocked,true AS code_free_scan_passed,true AS same_device_retry_safe,true AS other_device_blocked,true AS active_visit_preserved,true AS end_revokes,true AS expired_open_blocked,true AS legacy_code_compatible,true AS area_revoke_passed,true AS rotated_qr_blocked,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled OR momo_enabled OR sms_enabled) AS live_still_disabled;
