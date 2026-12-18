-- Read-only. Reports eligible restaurants and actual database inventory trigger definitions.
SELECT s.user_id AS seller_id,s.shop_name,s.slug,
 f.is_food_seller,f.accepting_orders,
 (SELECT count(*) FROM public.products p WHERE p.seller_id=s.user_id AND p.product_type='food' AND p.approval_status='approved' AND p.stock>0) AS available_food,
 (SELECT count(*) FROM public.dine_in_tables t WHERE t.seller_id=s.user_id AND t.active) AS active_tables,
 COALESCE(a.plan_name,'Not assigned') AS plan,
 COALESCE(NOT a.revoked AND a.expires_at>now() AND a.features->>'guest_ordering'='true' AND a.features->>'kitchen'='true',false) AS ordering_entitlement,
 COALESCE(c.ordering_enabled,false) AS live_ordering,COALESCE(c.momo_enabled,false) AS momo_enabled,COALESCE(c.sms_enabled,false) AS sms_enabled,
 EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=s.user_id AND p.phone_verified_at IS NOT NULL AND p.phone IS NOT NULL) AS owner_phone_verified
FROM public.seller_profiles s JOIN public.food_seller_settings f ON f.seller_id=s.user_id
LEFT JOIN public.restaurant_plan_assignments a ON a.seller_id=s.user_id LEFT JOIN public.dine_in_live_config c ON c.seller_id=s.user_id
WHERE s.status='approved' AND f.is_food_seller ORDER BY s.shop_name;
-- Inspect real PostgreSQL stock adjustment paths; no customer data.
SELECT c.relname AS table_name,t.tgname AS trigger_name,p.proname AS function_name,pg_get_triggerdef(t.oid) AS trigger_definition,
 pg_get_functiondef(p.oid) AS function_definition
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND NOT t.tgisinternal AND c.relname IN ('products','orders','order_items','food_order_details') AND (p.proname ILIKE '%stock%' OR pg_get_functiondef(p.oid) ILIKE '%stock%')
ORDER BY c.relname,t.tgname;
