-- Restrict the API role checker. Preserve all current-user RLS policies and
-- retain trusted internal cross-user checks in an owner-only schema.
-- Run once in the owner SQL editor. Any failed assertion aborts the transaction.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid = 'public.has_role(uuid,public.app_role)'::regprocedure
      AND p.prosecdef AND p.proowner = current_user::regrole::oid
  ) THEN
    RAISE EXCEPTION 'Unexpected role helper owner or security mode; stop for review';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE concat_ws(' ',qual,with_check) ILIKE '%has_role%'
      AND regexp_replace(
        regexp_replace(concat_ws(' ',qual,with_check),'[[:space:]]','','g'),
        '(public[.])?has_role[(]auth[.]uid[(][)],','','gi'
      ) ~* 'has_role[(]'
  ) THEN
    RAISE EXCEPTION 'Unexpected cross-user role policy; stop for review';
  END IF;
END $$;

CREATE SCHEMA kivora_role_private;
REVOKE ALL ON SCHEMA kivora_role_private FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION kivora_role_private.has_role(_user_id uuid,_role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role);
$$;
REVOKE ALL ON FUNCTION kivora_role_private.has_role(uuid,public.app_role)
FROM PUBLIC,anon,authenticated,service_role;

-- Preserve the behavior of the existing internal routines with nonliteral
-- current-user arguments. Do not change their own authorization or grants.
-- Fail closed if the installed database differs from the reviewed dependency list,
-- or the routine is not a definer owned by the migration owner.
DO $$
DECLARE f record;
DECLARE normalized text;
DECLARE rewritten text;
DECLARE reviewed_count integer := 0;
BEGIN
 FOR f IN
   SELECT p.oid,p.proname,p.proowner,p.prosecdef,p.prosrc
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.prokind='f'
     AND p.proname<>'has_role' AND p.prosrc ILIKE '%has_role%'
 LOOP
   normalized := regexp_replace(f.prosrc,'[[:space:]]','','g');
   normalized := regexp_replace(normalized,'(public[.])?has_role[(]auth[.]uid[(][)],','','gi');
   IF normalized !~* 'has_role[(]' THEN CONTINUE; END IF;
   IF f.proname NOT IN (
     'admin_ordinary_payment_event',
     'admin_ordinary_payment_reviews',
     'claim_referral_code',
     'create_pos_scanner_session',
     'create_subscription_payment_intent',
     'finalize_verified_subscription_payment',
     'get_or_create_my_referral_code',
     'is_approved_store_owner',
     'owner_close_ordinary_nonpayment',
     'pos_guest_scanner_action_internal',
     'record_pos_sale',
     'record_signup_referral'
   ) OR NOT f.prosecdef OR f.proowner<>current_user::regrole::oid
   THEN RAISE EXCEPTION 'Unexpected internal caller: %. Stop for review.',f.proname;
   END IF;
   rewritten := regexp_replace(pg_get_functiondef(f.oid),
      '(^|[^[:alnum:]_.])(public[.])?has_role[[:space:]]*[(]',E'\\1kivora_role_private.has_role(','gi');
   IF rewritten=pg_get_functiondef(f.oid) THEN
     RAISE EXCEPTION 'Unexpected role call syntax: %',f.proname;
   END IF;
   EXECUTE rewritten;
   reviewed_count := reviewed_count + 1;
 END LOOP;
 IF reviewed_count<>12 THEN RAISE EXCEPTION 'Expected 12 reviewed internal role callers, got %',reviewed_count; END IF;
END $$;

-- API and policy function retains its existing identity and call signature.
-- A caller may check only their own role, or use the trusted DB service role.
-- Anonymous callers return false, rather than breaking public catalogue RLS.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid,_role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT CASE
   WHEN current_setting('role',true)='service_role'
     OR (current_setting('role',true)='authenticated'
       AND auth.uid() IS NOT NULL AND auth.uid()=_user_id)
   THEN kivora_role_private.has_role(_user_id,_role)
   ELSE false
 END;
$$;
REVOKE ALL ON FUNCTION public.has_role(uuid,public.app_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_role(uuid,public.app_role) TO anon,authenticated,service_role;

-- Use real existing admin/non-admin identities without displaying them.
-- Local claims/roles are scoped to this transaction and never modify accounts.
DO $$
DECLARE admin_id uuid;
DECLARE customer_id uuid;
BEGIN
 SELECT user_id INTO admin_id FROM public.user_roles WHERE role='admin' LIMIT 1;
 SELECT u.id INTO customer_id FROM auth.users u WHERE NOT EXISTS
  (SELECT 1 FROM public.user_roles r WHERE r.user_id=u.id AND r.role='admin') LIMIT 1;
 IF admin_id IS NULL OR customer_id IS NULL THEN
   RAISE EXCEPTION 'Admin and non-admin test identities required';
 END IF;
 PERFORM set_config('kivora.test_admin',admin_id::text,true);
 PERFORM set_config('kivora.test_customer',customer_id::text,true);
 IF has_function_privilege('anon','kivora_role_private.has_role(uuid,public.app_role)','EXECUTE')
 OR has_function_privilege('authenticated','kivora_role_private.has_role(uuid,public.app_role)','EXECUTE')
 OR has_schema_privilege('anon','kivora_role_private','USAGE')
 OR has_schema_privilege('authenticated','kivora_role_private','USAGE')
 THEN RAISE EXCEPTION 'Private helper exposed'; END IF;
END $$;

SET LOCAL ROLE anon;
DO $$ BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF public.has_role(current_setting('kivora.test_admin')::uuid,'admin')
 THEN RAISE EXCEPTION 'Anonymous role exposure'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kivora.test_customer'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kivora.test_customer'),'role','authenticated')::text,true);
 IF public.has_role(current_setting('kivora.test_admin')::uuid,'admin')
 OR public.has_role(current_setting('kivora.test_customer')::uuid,'admin')
 THEN RAISE EXCEPTION 'Customer role exposure'; END IF;
 PERFORM set_config('request.jwt.claim.sub',current_setting('kivora.test_admin'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kivora.test_admin'),'role','authenticated')::text,true);
 IF NOT public.has_role(current_setting('kivora.test_admin')::uuid,'admin')
 THEN RAISE EXCEPTION 'Admin self-check broken'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF NOT public.has_role(current_setting('kivora.test_admin')::uuid,'admin')
 THEN RAISE EXCEPTION 'Service role check broken'; END IF;
END $$;
RESET ROLE;
COMMIT;
SELECT true AS anonymous_lookup_blocked,
 true AS cross_user_lookup_blocked,
 true AS admin_self_check_passed,
 true AS trusted_service_check_passed,
 NOT has_function_privilege('anon','kivora_role_private.has_role(uuid,public.app_role)','EXECUTE')
 AND NOT has_function_privilege('authenticated','kivora_role_private.has_role(uuid,public.app_role)','EXECUTE') AS private_helper_blocked;
-- Anonymous EXECUTE on the guarded public function is intentional: public
-- product/seller RLS policies also call it. It can no longer disclose roles.
