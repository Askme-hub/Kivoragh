-- Rollback-only assignment pilot test. Requires approved seller and admin account.
BEGIN;
DO $$
DECLARE seller uuid; DECLARE admin_id uuid;
BEGIN
 IF EXISTS(SELECT 1 FROM public.restaurant_plan_assignments) OR EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) THEN RAISE EXCEPTION 'Run on unassigned disabled pilot before enrollment'; END IF;
 SELECT s.user_id INTO seller FROM public.seller_profiles s WHERE s.status='approved' AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=s.user_id AND r.role='admin') AND (SELECT count(*) FROM public.dine_in_price_categories c WHERE c.seller_id=s.user_id)<20 AND (SELECT count(*) FROM public.dine_in_tables t WHERE t.seller_id=s.user_id)<200 ORDER BY s.user_id LIMIT 1;
 SELECT user_id INTO admin_id FROM public.user_roles WHERE role='admin' AND user_id<>seller LIMIT 1;
 IF seller IS NULL OR admin_id IS NULL THEN RAISE EXCEPTION 'Approved seller and separate admin required'; END IF;
 INSERT INTO public.food_seller_settings(seller_id,is_food_seller,accepting_orders) VALUES(seller,true,true) ON CONFLICT(seller_id) DO UPDATE SET is_food_seller=true,accepting_orders=true;
 INSERT INTO public.dine_in_settings(seller_id,indoor_enabled,outdoor_enabled) VALUES(seller,true,false) ON CONFLICT(seller_id) DO UPDATE SET indoor_enabled=true;
 UPDATE public.restaurant_subscription_plans SET table_limit=1,features=jsonb_set(jsonb_set(jsonb_set(features,'{custom_pricing}','false'),'{guest_ordering}','false'),'{kitchen}','false') WHERE id='starter';
 UPDATE public.restaurant_subscription_plans SET table_limit=200,features=jsonb_set(jsonb_set(jsonb_set(features,'{custom_pricing}','true'),'{guest_ordering}','true'),'{kitchen}','true') WHERE id='professional';
 PERFORM set_config('assignment_test.seller',seller::text,true);
 PERFORM set_config('assignment_test.admin',admin_id::text,true);
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE seller uuid:=current_setting('assignment_test.seller')::uuid; DECLARE blocked boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',seller::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',seller,'role','authenticated')::text,true);
 BEGIN PERFORM public.restaurant_assignment_admin_set(seller,'professional',30,NULL,false); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admin required' THEN RAISE; END IF; blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'Seller self assignment allowed'; END IF;
END $$;
DO $$
DECLARE seller uuid:=current_setting('assignment_test.seller')::uuid; DECLARE admin_id uuid:=current_setting('assignment_test.admin')::uuid;
DECLARE r jsonb; DECLARE blocked boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',admin_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
 r:=public.restaurant_assignment_admin_set(seller,'starter',30,NULL,false);
 IF r->'assignment'->>'active' IS DISTINCT FROM 'true' OR r->>'billing_enabled' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Grant failed'; END IF;
 IF jsonb_array_length(public.restaurant_assignment_admin_find(seller::text))<>1 THEN RAISE EXCEPTION 'Admin search failed'; END IF;
 BEGIN PERFORM public.restaurant_assignment_admin_set(seller,'professional',30,NULL,false); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Assignment changed; refresh first' THEN RAISE; END IF; blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'Stale grant accepted'; END IF;
 PERFORM set_config('assignment_test.version',r->'assignment'->>'updated_at',true);
END $$;
DO $$
DECLARE seller uuid:=current_setting('assignment_test.seller')::uuid; DECLARE r jsonb; DECLARE blocked boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',seller::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',seller,'role','authenticated')::text,true);
 r:=public.restaurant_assignment_seller_status();
 IF r->'assignment'->>'seller_id' IS DISTINCT FROM seller::text OR r->'assignment'->>'plan_id' IS DISTINCT FROM 'starter' THEN RAISE EXCEPTION 'Seller status failed'; END IF;
 IF (r->>'tables_used')::int=0 THEN PERFORM public.dine_in_save_table(NULL,'TEST '||left(gen_random_uuid()::text,8),'indoor','',true); END IF;
 BEGIN PERFORM public.dine_in_save_table(NULL,'TEST '||left(gen_random_uuid()::text,8),'indoor','',true); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Restaurant plan table limit or expiry' THEN RAISE; END IF; blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'Table cap bypass'; END IF;
 blocked:=false;
 BEGIN PERFORM public.dine_in_save_price_category(NULL,'TEST '||left(gen_random_uuid()::text,8),10); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Custom pricing not available on current restaurant plan' THEN RAISE; END IF; blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'Custom pricing bypass'; END IF;
END $$;
DO $$
DECLARE seller uuid:=current_setting('assignment_test.seller')::uuid; DECLARE admin_id uuid:=current_setting('assignment_test.admin')::uuid; DECLARE r jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',admin_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
 r:=public.restaurant_assignment_admin_set(seller,'professional',30,current_setting('assignment_test.version')::timestamptz,false);
 PERFORM set_config('assignment_test.version',r->'assignment'->>'updated_at',true);
 PERFORM set_config('request.jwt.claim.sub',seller::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',seller,'role','authenticated')::text,true);
 IF (public.restaurant_assignment_seller_status()->>'categories_used')::int>=20 THEN RAISE EXCEPTION 'Select test seller with fewer than 20 categories'; END IF;
 PERFORM public.dine_in_save_price_category(NULL,'TEST '||left(gen_random_uuid()::text,8),12);
END $$;
RESET ROLE;
DO $$
DECLARE seller uuid:=current_setting('assignment_test.seller')::uuid;
BEGIN
 IF public.dine_in_kitchen_enabled(seller) THEN RAISE EXCEPTION 'Plan enabled the kitchen pilot'; END IF;
 UPDATE public.restaurant_plan_assignments SET expires_at=now()-interval '1 day' WHERE seller_id=seller;
 IF public.restaurant_assignment_feature(seller,'custom_pricing') THEN RAISE EXCEPTION 'Expired plan feature allowed'; END IF;
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE seller uuid:=current_setting('assignment_test.seller')::uuid; DECLARE admin_id uuid:=current_setting('assignment_test.admin')::uuid; DECLARE r jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',admin_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
 r:=public.restaurant_assignment_admin_set(seller,NULL,NULL,current_setting('assignment_test.version')::timestamptz,true);
 IF r->'assignment'->>'active' IS DISTINCT FROM 'false' OR r->'assignment'->>'revoked' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Revocation failed'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT count(*) FROM public.restaurant_plan_assignment_events WHERE seller_id=current_setting('assignment_test.seller')::uuid)<>3 THEN RAISE EXCEPTION 'Audit count incorrect'; END IF;
END $$;
ROLLBACK;
SELECT true AS admin_grant_passed,true AS seller_self_grant_blocked,true AS stale_grant_blocked,true AS table_cap_passed,true AS feature_gate_passed,true AS upgrade_passed,true AS expiry_passed,true AS revocation_passed,true AS audit_passed,
 NOT EXISTS(SELECT 1 FROM public.restaurant_plan_assignments) AS no_assignments_persisted,
 NOT EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) AS kitchen_pilot_still_disabled;
