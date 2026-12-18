-- Restaurant subscription plan drafts. Nothing enrolls, bills, changes seller plans,
-- grants entitlements or activates Dine-In. Admin-managed independent draft catalogue.
BEGIN;
CREATE TABLE IF NOT EXISTS public.restaurant_subscription_plans(
 id text PRIMARY KEY CHECK(id IN ('starter','basic','professional','premium')),
 name text NOT NULL CHECK(char_length(btrim(name)) BETWEEN 1 AND 50 AND name !~ '[[:cntrl:]]'),
 monthly_price numeric(10,2) NOT NULL CHECK(monthly_price BETWEEN 0 AND 10000),
 yearly_price numeric(10,2) CHECK(yearly_price BETWEEN 0 AND 120000),
 trial_days integer NOT NULL CHECK(trial_days BETWEEN 0 AND 90),
 table_limit integer NOT NULL CHECK(table_limit BETWEEN 1 AND 200),
 staff_limit integer NOT NULL CHECK(staff_limit BETWEEN 0 AND 100),
 branch_limit integer NOT NULL CHECK(branch_limit BETWEEN 1 AND 20),
 sms_allowance integer NOT NULL CHECK(sms_allowance BETWEEN 0 AND 10000),
 features jsonb NOT NULL CHECK(jsonb_typeof(features)='object'),
 preview_visible boolean NOT NULL DEFAULT false,
 sort_order integer NOT NULL CHECK(sort_order BETWEEN 0 AND 3),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((id='starter' AND monthly_price=0 AND (yearly_price IS NULL OR yearly_price=0) AND trial_days=0)
 OR (id<>'starter' AND monthly_price>0 AND (yearly_price IS NULL OR yearly_price>0)))
);
CREATE TABLE IF NOT EXISTS public.restaurant_subscription_plan_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 plan_id text NOT NULL REFERENCES public.restaurant_subscription_plans(id),
 actor uuid NOT NULL,
 before_value jsonb NOT NULL,
 after_value jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.restaurant_subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_subscription_plan_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.restaurant_subscription_plans,public.restaurant_subscription_plan_events FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO public.restaurant_subscription_plans(id,name,monthly_price,yearly_price,trial_days,table_limit,staff_limit,branch_limit,sms_allowance,features,preview_visible,sort_order)
VALUES
 ('starter','Starter',0,NULL,0,3,0,1,0,'{"guest_ordering":false,"kitchen":false,"momo":false,"custom_pricing":false,"reports":false,"pos":false,"loyalty":false}',false,0),
 ('basic','Basic',49,NULL,30,15,0,1,0,'{"guest_ordering":true,"kitchen":true,"momo":true,"custom_pricing":false,"reports":true,"pos":false,"loyalty":false}',false,1),
 ('professional','Professional',99,NULL,30,50,10,1,0,'{"guest_ordering":true,"kitchen":true,"momo":true,"custom_pricing":true,"reports":true,"pos":true,"loyalty":false}',false,2),
 ('premium','Premium',199,NULL,30,200,30,3,0,'{"guest_ordering":true,"kitchen":true,"momo":true,"custom_pricing":true,"reports":true,"pos":true,"loyalty":true}',false,3)
ON CONFLICT(id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.restaurant_plan_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role='admin');
$$;
CREATE OR REPLACE FUNCTION public.restaurant_plan_admin_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT public.restaurant_plan_is_admin() THEN RAISE EXCEPTION 'Admin required'; END IF;
 RETURN COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.sort_order) FROM public.restaurant_subscription_plans p),'[]'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION public.restaurant_plan_admin_save(
 _id text,_version timestamptz,_name text,_monthly numeric,_yearly numeric,_trial integer,
 _tables integer,_staff integer,_branches integer,_sms integer,_features jsonb,_preview boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE old_plan public.restaurant_subscription_plans%ROWTYPE;
DECLARE new_plan public.restaurant_subscription_plans%ROWTYPE;
BEGIN
 IF NOT public.restaurant_plan_is_admin() THEN RAISE EXCEPTION 'Admin required'; END IF;
 IF _version IS NULL OR _name IS NULL OR _monthly IS NULL OR _monthly<>round(_monthly,2)
 OR (_yearly IS NOT NULL AND _yearly<>round(_yearly,2)) OR _trial IS NULL OR _tables IS NULL
 OR _staff IS NULL OR _branches IS NULL OR _sms IS NULL OR _preview IS NULL
 OR _features IS NULL OR jsonb_typeof(_features)<>'object'
 THEN RAISE EXCEPTION 'Invalid plan'; END IF;
 IF NOT (_features ?& ARRAY['guest_ordering','kitchen','momo','custom_pricing','reports','pos','loyalty'])
 OR (SELECT count(*) FROM jsonb_object_keys(_features))<>7
 OR EXISTS(SELECT 1 FROM jsonb_each(_features) f WHERE jsonb_typeof(f.value)<>'boolean')
 THEN RAISE EXCEPTION 'Invalid plan features'; END IF;
 SELECT * INTO old_plan FROM public.restaurant_subscription_plans WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR old_plan.updated_at IS DISTINCT FROM _version THEN RAISE EXCEPTION 'Plan changed; refresh before saving'; END IF;
 UPDATE public.restaurant_subscription_plans SET name=btrim(_name),monthly_price=_monthly,yearly_price=_yearly,
 trial_days=_trial,table_limit=_tables,staff_limit=_staff,branch_limit=_branches,sms_allowance=_sms,
 features=_features,preview_visible=_preview,updated_at=clock_timestamp() WHERE id=_id RETURNING * INTO new_plan;
 INSERT INTO public.restaurant_subscription_plan_events(plan_id,actor,before_value,after_value)
 VALUES(_id,auth.uid(),to_jsonb(old_plan),to_jsonb(new_plan));
 RETURN to_jsonb(new_plan);
END $$;
-- Only approved food sellers can preview deliberately visible drafts. No enrolment RPC.
CREATE OR REPLACE FUNCTION public.restaurant_plan_seller_preview()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM public.seller_profiles s JOIN public.food_seller_settings f ON f.seller_id=s.user_id
 WHERE s.user_id=auth.uid() AND s.status='approved' AND f.is_food_seller)
 THEN jsonb_build_object('eligible',true,'enrollment_enabled',false,'plans',COALESCE((SELECT jsonb_agg(jsonb_build_object(
 'id',p.id,'name',p.name,'monthly_price',p.monthly_price,'yearly_price',p.yearly_price,'trial_days',p.trial_days,'table_limit',p.table_limit,
 'staff_limit',p.staff_limit,'branch_limit',p.branch_limit,'sms_allowance',p.sms_allowance,'features',p.features) ORDER BY p.sort_order)
 FROM public.restaurant_subscription_plans p WHERE p.preview_visible),'[]'::jsonb))
 ELSE jsonb_build_object('eligible',false,'enrollment_enabled',false,'plans','[]'::jsonb) END;
$$;
REVOKE ALL ON FUNCTION public.restaurant_plan_is_admin(),public.restaurant_plan_admin_list(),public.restaurant_plan_admin_save(text,timestamptz,text,numeric,numeric,integer,integer,integer,integer,integer,jsonb,boolean),public.restaurant_plan_seller_preview() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.restaurant_plan_admin_list(),public.restaurant_plan_admin_save(text,timestamptz,text,numeric,numeric,integer,integer,integer,integer,integer,jsonb,boolean),public.restaurant_plan_seller_preview() TO authenticated;
COMMIT;
SELECT (SELECT count(*)=4 FROM public.restaurant_subscription_plans) AS four_draft_plans,
 NOT EXISTS(SELECT 1 FROM public.restaurant_subscription_plans WHERE preview_visible) AS previews_hidden,
 (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.restaurant_subscription_plans'::regclass,'public.restaurant_subscription_plan_events'::regclass)) AS rls_enabled,
 NOT has_table_privilege('authenticated','public.restaurant_subscription_plans','UPDATE') AND NOT has_table_privilege('authenticated','public.restaurant_subscription_plans','INSERT') AS direct_edits_blocked,
 NOT has_table_privilege('authenticated','public.restaurant_subscription_plan_events','SELECT') AND NOT has_table_privilege('anon','public.restaurant_subscription_plan_events','SELECT') AS audit_private,
 NOT has_function_privilege('anon','public.restaurant_plan_admin_list()','EXECUTE') AND NOT has_function_privilege('anon','public.restaurant_plan_admin_save(text,timestamptz,text,numeric,numeric,integer,integer,integer,integer,integer,jsonb,boolean)','EXECUTE') AS anonymous_blocked,
 NOT has_function_privilege('authenticated','public.restaurant_plan_is_admin()','EXECUTE') AS helper_private;
