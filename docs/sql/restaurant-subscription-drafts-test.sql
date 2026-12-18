-- Run entire file after restaurant-subscription-drafts.sql. Everything rolls back.
BEGIN;
DO $$
DECLARE admin_user uuid; DECLARE customer uuid; DECLARE seller uuid;
BEGIN
 SELECT user_id INTO admin_user FROM public.user_roles WHERE role='admin' LIMIT 1;
 SELECT u.id INTO customer FROM auth.users u WHERE NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=u.id AND r.role='admin') LIMIT 1;
 SELECT s.user_id INTO seller FROM public.seller_profiles s WHERE s.status='approved' LIMIT 1;
 IF admin_user IS NULL OR customer IS NULL OR seller IS NULL THEN RAISE EXCEPTION 'Admin, non-admin account and approved seller required'; END IF;
 IF EXISTS(SELECT 1 FROM public.restaurant_subscription_plans WHERE preview_visible) THEN RAISE EXCEPTION 'Hide all previews before this rollback test'; END IF;
 INSERT INTO public.food_seller_settings(seller_id,is_food_seller,accepting_orders) VALUES(seller,true,false)
 ON CONFLICT(seller_id) DO UPDATE SET is_food_seller=true;
 PERFORM set_config('restaurant_test.admin',admin_user::text,true);
 PERFORM set_config('restaurant_test.customer',customer::text,true);
 PERFORM set_config('restaurant_test.seller',seller::text,true);
 PERFORM set_config('restaurant_test.version',(SELECT updated_at::text FROM public.restaurant_subscription_plans WHERE id='basic'),true);
 PERFORM set_config('restaurant_test.before',(SELECT to_jsonb(p)::text FROM public.restaurant_subscription_plans p WHERE id='basic'),true);
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE denied boolean:=false;
DECLARE p jsonb:=current_setting('restaurant_test.before')::jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('restaurant_test.customer'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('restaurant_test.customer'),'role','authenticated')::text,true);
 BEGIN PERFORM public.restaurant_plan_admin_list(); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admin required' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Customer list permitted'; END IF;
 denied:=false;
 BEGIN PERFORM public.restaurant_plan_admin_save('basic',current_setting('restaurant_test.version')::timestamptz,'TEST',50,NULL,30,15,0,1,0,p->'features',true);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admin required' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Customer edit permitted'; END IF;
 PERFORM set_config('request.jwt.claim.sub',current_setting('restaurant_test.seller'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('restaurant_test.seller'),'role','authenticated')::text,true);
 IF (public.restaurant_plan_seller_preview()->>'eligible') IS DISTINCT FROM 'true'
 OR jsonb_array_length(public.restaurant_plan_seller_preview()->'plans') IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'Hidden drafts leaked or eligibility failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE p jsonb:=current_setting('restaurant_test.before')::jsonb; DECLARE result jsonb; DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('restaurant_test.admin'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('restaurant_test.admin'),'role','authenticated')::text,true);
 IF jsonb_array_length(public.restaurant_plan_admin_list()) IS DISTINCT FROM 4 THEN RAISE EXCEPTION 'Admin list failed'; END IF;
 result:=public.restaurant_plan_admin_save('basic',current_setting('restaurant_test.version')::timestamptz,'Basic TEST',51,500,10,12,2,1,10,p->'features',true);
 IF (result->>'monthly_price')::numeric IS DISTINCT FROM 51::numeric OR (result->>'yearly_price')::numeric IS DISTINCT FROM 500::numeric
 OR (result->>'table_limit')::int IS DISTINCT FROM 12 OR (result->>'preview_visible') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Admin save failed'; END IF;
 BEGIN PERFORM public.restaurant_plan_admin_save('basic',current_setting('restaurant_test.version')::timestamptz,'Stale',51,500,10,12,2,1,10,p->'features',true);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Plan changed; refresh before saving' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Stale save permitted'; END IF;
 denied:=false;
 BEGIN PERFORM public.restaurant_plan_admin_save('basic',(result->>'updated_at')::timestamptz,'Invalid',-1,NULL,30,15,0,1,0,p->'features',true);
 EXCEPTION WHEN check_violation THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Negative price allowed'; END IF;
 denied:=false;
 BEGIN PERFORM public.restaurant_plan_admin_save('basic',(result->>'updated_at')::timestamptz,'Invalid',50,NULL,30,15,0,1,0,'{"unexpected":true}'::jsonb,true);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Invalid plan features' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Invalid features permitted'; END IF;
 PERFORM set_config('request.jwt.claim.sub',current_setting('restaurant_test.seller'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('restaurant_test.seller'),'role','authenticated')::text,true);
 result:=public.restaurant_plan_seller_preview();
 IF (result->>'enrollment_enabled') IS DISTINCT FROM 'false' OR jsonb_array_length(result->'plans') IS DISTINCT FROM 1 OR (result->'plans'->0->>'monthly_price')::numeric IS DISTINCT FROM 51::numeric THEN RAISE EXCEPTION 'Seller preview failed'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.restaurant_subscription_plan_events WHERE plan_id='basic' AND actor=current_setting('restaurant_test.admin')::uuid AND before_value=current_setting('restaurant_test.before')::jsonb AND after_value->>'name'='Basic TEST') THEN RAISE EXCEPTION 'Plan audit failed'; END IF;
END $$;
ROLLBACK;
SELECT true AS customer_admin_blocked,true AS hidden_drafts_private,true AS admin_edit_passed,true AS stale_edit_blocked,true AS invalid_price_blocked,true AS invalid_features_blocked,true AS seller_preview_passed,true AS enrollment_disabled,true AS audit_passed,
 NOT EXISTS(SELECT 1 FROM public.restaurant_subscription_plans WHERE preview_visible) AS previews_still_hidden;
