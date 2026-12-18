-- Restaurant plan pilot: complimentary administrator assignments only.
-- Run after restaurant subscription drafts and dining category pricing.
-- Does not enable kitchen pilot flags, payment, SMS, staff, branches or marketplace entitlements.
BEGIN;
CREATE TABLE IF NOT EXISTS public.restaurant_plan_assignments(
 seller_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 plan_id text NOT NULL REFERENCES public.restaurant_subscription_plans(id),
 plan_name text NOT NULL,
 table_limit integer NOT NULL CHECK(table_limit BETWEEN 1 AND 200),
 features jsonb NOT NULL CHECK(jsonb_typeof(features)='object'),
 expires_at timestamptz NOT NULL,
 revoked boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS public.restaurant_plan_assignment_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 seller_id uuid NOT NULL,
 actor uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('grant','revoke')),
 before_value jsonb,
 after_value jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.restaurant_plan_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_plan_assignment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.restaurant_plan_assignments,public.restaurant_plan_assignment_events FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.restaurant_assignment_status(_seller uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
 'assignment',(SELECT to_jsonb(a)||jsonb_build_object('active',NOT a.revoked AND a.expires_at>now()) FROM public.restaurant_plan_assignments a WHERE a.seller_id=_seller),
 'tables_used',(SELECT count(*) FROM public.dine_in_tables WHERE seller_id=_seller),
 'categories_used',(SELECT count(*) FROM public.dine_in_price_categories WHERE seller_id=_seller),
 'billing_enabled',false);
$$;
CREATE OR REPLACE FUNCTION public.restaurant_assignment_seller_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM public.seller_profiles s JOIN public.food_seller_settings f ON f.seller_id=s.user_id WHERE s.user_id=auth.uid() AND s.status='approved' AND f.is_food_seller)
 THEN public.restaurant_assignment_status(auth.uid()) ELSE NULL END;
$$;
CREATE OR REPLACE FUNCTION public.restaurant_assignment_admin_find(_search text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT public.restaurant_plan_is_admin() THEN RAISE EXCEPTION 'Admin required'; END IF;
 IF _search IS NULL OR char_length(btrim(_search)) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'Enter shop name or seller ID'; END IF;
 RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('seller_id',p.user_id,'shop_name',p.shop_name,'usage',public.restaurant_assignment_status(p.user_id))) FROM (
 SELECT s.user_id,s.shop_name FROM public.seller_profiles s JOIN public.food_seller_settings f ON f.seller_id=s.user_id
 WHERE s.status='approved' AND f.is_food_seller AND (s.user_id::text=btrim(_search) OR strpos(lower(s.shop_name),lower(btrim(_search)))>0)
 ORDER BY s.shop_name,s.user_id LIMIT 25) p),'[]'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION public.restaurant_assignment_admin_set(_seller uuid,_plan text,_days integer,_version timestamptz,_revoke boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE prev public.restaurant_plan_assignments%ROWTYPE; DECLARE next_row public.restaurant_plan_assignments%ROWTYPE;
DECLARE p public.restaurant_subscription_plans%ROWTYPE;
BEGIN
 IF NOT public.restaurant_plan_is_admin() THEN RAISE EXCEPTION 'Admin required'; END IF;
 IF _seller IS NULL OR _revoke IS NULL THEN RAISE EXCEPTION 'Invalid assignment'; END IF;
 -- Serialize grants and configuration changes with table/category creation.
 PERFORM 1 FROM public.seller_profiles s WHERE s.user_id=_seller FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Seller unavailable'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=_seller FOR UPDATE;
 SELECT * INTO prev FROM public.restaurant_plan_assignments WHERE seller_id=_seller FOR UPDATE;
 IF prev.updated_at IS DISTINCT FROM _version THEN RAISE EXCEPTION 'Assignment changed; refresh first'; END IF;
 IF _revoke THEN
  IF prev.seller_id IS NULL THEN RAISE EXCEPTION 'No assignment'; END IF;
  UPDATE public.restaurant_plan_assignments SET revoked=true,updated_at=clock_timestamp() WHERE seller_id=_seller RETURNING * INTO next_row;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM public.seller_profiles s JOIN public.food_seller_settings f ON f.seller_id=s.user_id WHERE s.user_id=_seller AND s.status='approved' AND f.is_food_seller) THEN RAISE EXCEPTION 'Approved food seller required'; END IF;
  IF _days IS NULL OR _days NOT BETWEEN 1 AND 90 THEN RAISE EXCEPTION 'Pilot access must be 1 to 90 days'; END IF;
  SELECT * INTO p FROM public.restaurant_subscription_plans WHERE id=_plan;
  IF NOT FOUND THEN RAISE EXCEPTION 'Plan unavailable'; END IF;
  INSERT INTO public.restaurant_plan_assignments(seller_id,plan_id,plan_name,table_limit,features,expires_at,revoked)
  VALUES(_seller,p.id,p.name,p.table_limit,p.features,clock_timestamp()+make_interval(days=>_days),false)
  ON CONFLICT(seller_id) DO UPDATE SET plan_id=excluded.plan_id,plan_name=excluded.plan_name,table_limit=excluded.table_limit,
   features=excluded.features,expires_at=excluded.expires_at,revoked=false,updated_at=clock_timestamp()
  RETURNING * INTO next_row;
 END IF;
 INSERT INTO public.restaurant_plan_assignment_events(seller_id,actor,action,before_value,after_value)
 VALUES(_seller,auth.uid(),CASE WHEN _revoke THEN 'revoke' ELSE 'grant' END,CASE WHEN prev.seller_id IS NULL THEN NULL ELSE to_jsonb(prev) END,to_jsonb(next_row));
 RETURN public.restaurant_assignment_status(_seller);
END $$;

-- Unassigned restaurants retain existing test/menu behaviour: no automatic enrolment.
-- Assigned restaurants are subject to their snapshot; expiry/revocation blocks NEW paid-feature changes.
-- Existing published menu prices and recorded tickets are preserved; cleanup/deactivation remains possible.
CREATE OR REPLACE FUNCTION public.restaurant_assignment_feature(_seller uuid,_feature text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT COALESCE((SELECT NOT a.revoked AND a.expires_at>now() AND a.features->>_feature='true'
 FROM public.restaurant_plan_assignments a WHERE a.seller_id=_seller),true);
$$;
CREATE OR REPLACE FUNCTION public.restaurant_guard_table_plan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a public.restaurant_plan_assignments%ROWTYPE;
BEGIN
 IF TG_OP='INSERT' THEN
  PERFORM 1 FROM public.dine_in_settings WHERE seller_id=NEW.seller_id FOR UPDATE;
  SELECT * INTO a FROM public.restaurant_plan_assignments WHERE seller_id=NEW.seller_id;
  IF FOUND AND (a.revoked OR a.expires_at<=now() OR (SELECT count(*) FROM public.dine_in_tables WHERE seller_id=NEW.seller_id)>=a.table_limit) THEN
   RAISE EXCEPTION 'Restaurant plan table limit or expiry';
  END IF;
 END IF;
 IF NEW.price_category_id IS NOT NULL THEN
  IF TG_OP='INSERT' OR OLD.price_category_id IS DISTINCT FROM NEW.price_category_id THEN
   IF NOT public.restaurant_assignment_feature(NEW.seller_id,'custom_pricing') THEN RAISE EXCEPTION 'Custom pricing not available on current restaurant plan'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS restaurant_guard_table_plan ON public.dine_in_tables;
CREATE TRIGGER restaurant_guard_table_plan BEFORE INSERT OR UPDATE OF price_category_id ON public.dine_in_tables FOR EACH ROW EXECUTE FUNCTION public.restaurant_guard_table_plan();
CREATE OR REPLACE FUNCTION public.restaurant_guard_pricing_plan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT public.restaurant_assignment_feature(NEW.seller_id,'custom_pricing') THEN RAISE EXCEPTION 'Custom pricing not available on current restaurant plan'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS restaurant_guard_category_plan ON public.dine_in_price_categories;
CREATE TRIGGER restaurant_guard_category_plan BEFORE INSERT OR UPDATE ON public.dine_in_price_categories FOR EACH ROW EXECUTE FUNCTION public.restaurant_guard_pricing_plan();
DROP TRIGGER IF EXISTS restaurant_guard_override_plan ON public.dine_in_price_overrides;
CREATE TRIGGER restaurant_guard_override_plan BEFORE INSERT OR UPDATE ON public.dine_in_price_overrides FOR EACH ROW EXECUTE FUNCTION public.restaurant_guard_pricing_plan();

-- The existing private kitchen pilot flag is still required. No assignments enable it.
CREATE OR REPLACE FUNCTION public.dine_in_kitchen_enabled(_seller uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot k JOIN public.seller_profiles s ON s.user_id=k.seller_id
 JOIN public.food_seller_settings f ON f.seller_id=k.seller_id
 WHERE k.seller_id=_seller AND k.enabled AND s.status='approved' AND f.is_food_seller AND f.accepting_orders)
 AND public.restaurant_assignment_feature(_seller,'guest_ordering') AND public.restaurant_assignment_feature(_seller,'kitchen');
$$;
REVOKE ALL ON FUNCTION public.restaurant_assignment_status(uuid),public.restaurant_assignment_seller_status(),public.restaurant_assignment_admin_find(text),public.restaurant_assignment_admin_set(uuid,text,integer,timestamptz,boolean),public.restaurant_assignment_feature(uuid,text),public.restaurant_guard_table_plan(),public.restaurant_guard_pricing_plan() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.restaurant_assignment_seller_status(),public.restaurant_assignment_admin_find(text),public.restaurant_assignment_admin_set(uuid,text,integer,timestamptz,boolean) TO authenticated;
COMMIT;
SELECT (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.restaurant_plan_assignments'::regclass,'public.restaurant_plan_assignment_events'::regclass)) AS rls_enabled,
 NOT has_table_privilege('authenticated','public.restaurant_plan_assignments','INSERT') AND NOT has_table_privilege('authenticated','public.restaurant_plan_assignments','UPDATE') AS direct_writes_blocked,
 NOT has_table_privilege('authenticated','public.restaurant_plan_assignment_events','SELECT') AS audit_private,
 NOT has_function_privilege('anon','public.restaurant_assignment_admin_set(uuid,text,integer,timestamptz,boolean)','EXECUTE') AS anonymous_blocked,
 NOT has_function_privilege('authenticated','public.restaurant_assignment_status(uuid)','EXECUTE') AND NOT has_function_privilege('authenticated','public.restaurant_assignment_feature(uuid,text)','EXECUTE') AS helpers_private,
 NOT EXISTS(SELECT 1 FROM public.restaurant_plan_assignments) AS no_auto_enrollment,
 NOT EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) AS kitchen_pilot_disabled;
