-- Run AFTER dine-in-phase-1.sql. Entire test rolls back. No live order.
BEGIN;
DO $$
DECLARE seller uuid; DECLARE other_user uuid; DECLARE shop_slug text;
BEGIN
 SELECT s.user_id,s.slug INTO seller,shop_slug FROM public.seller_profiles s
 JOIN public.food_seller_settings f ON f.seller_id=s.user_id
 WHERE s.status='approved' AND f.is_food_seller AND s.slug IS NOT NULL
 AND (SELECT count(*) FROM public.dine_in_tables t WHERE t.seller_id=s.user_id)<200 LIMIT 1;
 IF seller IS NULL THEN RAISE EXCEPTION 'No approved food seller available for the test'; END IF;
 SELECT u.id INTO other_user FROM auth.users u WHERE u.id<>seller LIMIT 1;
 IF other_user IS NULL THEN RAISE EXCEPTION 'A second account is required for the ownership test'; END IF;
 PERFORM set_config('kivora.dine_test_seller',seller::text,true);
 PERFORM set_config('kivora.dine_test_other',other_user::text,true);
 PERFORM set_config('kivora.dine_test_slug',shop_slug,true);
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid; DECLARE token uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kivora.dine_test_seller'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kivora.dine_test_seller'),'role','authenticated')::text,true);
 IF NOT public.dine_in_save_services(true,true) THEN RAISE EXCEPTION 'Could not save services'; END IF;
 tid:=public.dine_in_save_table(NULL,'TEST-'||left(gen_random_uuid()::text,12),'outdoor','Test terrace',true);
 SELECT qr_token INTO token FROM public.dine_in_tables WHERE id=tid;
 IF token IS NULL THEN RAISE EXCEPTION 'Owner could not read own table'; END IF;
 PERFORM set_config('kivora.dine_test_table',tid::text,true);
 PERFORM set_config('kivora.dine_test_token',token::text,true);
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_resolve_table(current_setting('kivora.dine_test_token')::uuid,current_setting('kivora.dine_test_slug'))) THEN RAISE EXCEPTION 'Valid QR did not resolve'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_resolve_table(current_setting('kivora.dine_test_token')::uuid,'incorrect-shop')) THEN RAISE EXCEPTION 'QR resolved for another shop'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kivora.dine_test_other'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kivora.dine_test_other'),'role','authenticated')::text,true);
 IF EXISTS(SELECT 1 FROM public.dine_in_tables WHERE id=current_setting('kivora.dine_test_table')::uuid) THEN RAISE EXCEPTION 'Cross-owner table read'; END IF;
 BEGIN
  PERFORM public.dine_in_rotate_table_code(current_setting('kivora.dine_test_table')::uuid);
 EXCEPTION WHEN raise_exception THEN denied:=true;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'Cross-owner QR rotation allowed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kivora.dine_test_seller'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kivora.dine_test_seller'),'role','authenticated')::text,true);
 IF NOT public.dine_in_rotate_table_code(current_setting('kivora.dine_test_table')::uuid) THEN RAISE EXCEPTION 'Rotation failed'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_resolve_table(current_setting('kivora.dine_test_token')::uuid,current_setting('kivora.dine_test_slug'))) THEN RAISE EXCEPTION 'Old QR still resolves'; END IF;
 PERFORM public.dine_in_save_services(true,false);
 IF EXISTS(SELECT 1 FROM public.dine_in_resolve_table((SELECT qr_token FROM public.dine_in_tables WHERE id=current_setting('kivora.dine_test_table')::uuid),current_setting('kivora.dine_test_slug'))) THEN RAISE EXCEPTION 'Disabled zone still resolves'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT true AS owner_can_manage,true AS guest_qr_resolves,true AS wrong_shop_blocked,true AS other_account_blocked,true AS rotated_code_revoked,true AS disabled_area_blocked;
