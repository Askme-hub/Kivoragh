-- Kivora Dine-In Phase 2. No orders, charges, SMS or account creation.
BEGIN;
CREATE TABLE IF NOT EXISTS public.dine_in_checkins (
 table_id uuid PRIMARY KEY REFERENCES public.dine_in_tables(id) ON DELETE CASCADE,
 qr_token uuid NOT NULL,
 invite_hash bytea,
 invite_expires timestamptz NOT NULL,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 8),
 guest_hash bytea,
 session_expires timestamptz,
 CHECK ((guest_hash IS NULL)=(session_expires IS NULL)),
 CHECK (guest_hash IS NULL OR invite_hash IS NULL)
);
ALTER TABLE public.dine_in_checkins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dine_in_checkins FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.dine_in_checkin_available(_id uuid,_token uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.dine_in_tables t
 JOIN public.dine_in_settings d ON d.seller_id=t.seller_id
 JOIN public.seller_profiles s ON s.user_id=t.seller_id
 JOIN public.food_seller_settings f ON f.seller_id=t.seller_id
 WHERE t.id=_id AND t.qr_token=_token AND t.active AND s.status='approved' AND f.is_food_seller
 AND ((t.area='indoor' AND d.indoor_enabled) OR (t.area='outdoor' AND d.outdoor_enabled)));
$$;

CREATE OR REPLACE FUNCTION public.dine_in_issue_checkin(_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t public.dine_in_tables%ROWTYPE;
DECLARE c public.dine_in_checkins%ROWTYPE;
DECLARE code text:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not available'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=auth.uid() FOR UPDATE;
 SELECT * INTO t FROM public.dine_in_tables WHERE id=_id AND seller_id=auth.uid() FOR UPDATE;
 IF NOT FOUND OR NOT public.dine_in_checkin_available(t.id,t.qr_token) THEN RAISE EXCEPTION 'Not available'; END IF;
 SELECT * INTO c FROM public.dine_in_checkins WHERE table_id=t.id;
 IF c.guest_hash IS NOT NULL AND c.session_expires>now() AND c.qr_token=t.qr_token THEN RAISE EXCEPTION 'End current session first'; END IF;
 INSERT INTO public.dine_in_checkins(table_id,qr_token,invite_hash,invite_expires)
 VALUES(t.id,t.qr_token,sha256(convert_to(code,'UTF8')),now()+interval '10 minutes')
 ON CONFLICT(table_id) DO UPDATE SET qr_token=excluded.qr_token,invite_hash=excluded.invite_hash,
 invite_expires=excluded.invite_expires,attempts=0,guest_hash=NULL,session_expires=NULL;
 RETURN code;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_end_checkin(_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not available'; END IF;
 PERFORM 1 FROM public.dine_in_tables WHERE id=_id AND seller_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Not available'; END IF;
 DELETE FROM public.dine_in_checkins WHERE table_id=_id;
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_owner_checkins()
RETURNS TABLE(table_id uuid,state text,expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT c.table_id,CASE WHEN c.guest_hash IS NOT NULL THEN 'checked_in' ELSE 'waiting' END,
 COALESCE(c.session_expires,c.invite_expires)
 FROM public.dine_in_checkins c JOIN public.dine_in_tables t ON t.id=c.table_id
 WHERE t.seller_id=auth.uid() AND public.dine_in_checkin_available(t.id,c.qr_token)
 AND ((c.guest_hash IS NOT NULL AND c.session_expires>now())
 OR (c.invite_hash IS NOT NULL AND c.invite_expires>now() AND c.attempts<8));
$$;

CREATE OR REPLACE FUNCTION public.dine_in_join_checkin(_token uuid,_slug text,_code text,_secret uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t public.dine_in_tables%ROWTYPE;
DECLARE c public.dine_in_checkins%ROWTYPE;
DECLARE h bytea;
BEGIN
 IF _secret IS NULL OR _secret='00000000-0000-0000-0000-000000000000' OR _code IS NULL OR _code !~ '^[A-F0-9]{12}$' OR _slug IS NULL OR char_length(_slug)>200 THEN RETURN false; END IF;
 SELECT t0.* INTO t FROM public.dine_in_tables t0 JOIN public.seller_profiles s ON s.user_id=t0.seller_id
 WHERE t0.qr_token=_token AND s.slug=_slug;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=t.seller_id FOR UPDATE;
 SELECT t0.* INTO t FROM public.dine_in_tables t0 WHERE t0.id=t.id AND t0.qr_token=_token FOR UPDATE;
 IF NOT FOUND OR NOT public.dine_in_checkin_available(t.id,_token) OR NOT EXISTS(SELECT 1 FROM public.seller_profiles WHERE user_id=t.seller_id AND slug=_slug) THEN RETURN false; END IF;
 SELECT * INTO c FROM public.dine_in_checkins WHERE table_id=t.id AND qr_token=_token;
 IF NOT FOUND THEN RETURN false; END IF;
 h:=sha256(convert_to(_secret::text,'UTF8'));
 IF c.guest_hash IS NOT NULL THEN RETURN c.guest_hash=h AND c.session_expires>now(); END IF;
 IF c.invite_hash IS NULL OR c.invite_expires<=now() OR c.attempts>=8 THEN RETURN false; END IF;
 IF c.invite_hash<>sha256(convert_to(_code,'UTF8')) THEN
  UPDATE public.dine_in_checkins SET attempts=attempts+1 WHERE table_id=t.id;
  RETURN false;
 END IF;
 UPDATE public.dine_in_checkins SET guest_hash=h,invite_hash=NULL,session_expires=now()+interval '4 hours' WHERE table_id=t.id;
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_guest_checkin(_token uuid,_slug text,_secret uuid)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT c.session_expires FROM public.dine_in_checkins c
 JOIN public.dine_in_tables t ON t.id=c.table_id
 JOIN public.seller_profiles s ON s.user_id=t.seller_id
 WHERE t.qr_token=_token AND c.qr_token=_token AND s.slug=_slug
 AND c.guest_hash=sha256(convert_to(_secret::text,'UTF8'))
 AND c.session_expires>now() AND public.dine_in_checkin_available(t.id,_token);
$$;

CREATE OR REPLACE FUNCTION public.dine_in_revoke_table_checkin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.qr_token IS DISTINCT FROM OLD.qr_token OR NEW.area IS DISTINCT FROM OLD.area OR NEW.label IS DISTINCT FROM OLD.label OR NEW.section IS DISTINCT FROM OLD.section OR NOT NEW.active THEN
  DELETE FROM public.dine_in_checkins WHERE table_id=NEW.id;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS dine_in_revoke_table_checkin ON public.dine_in_tables;
CREATE TRIGGER dine_in_revoke_table_checkin AFTER UPDATE ON public.dine_in_tables FOR EACH ROW EXECUTE FUNCTION public.dine_in_revoke_table_checkin();
CREATE OR REPLACE FUNCTION public.dine_in_revoke_area_checkin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 DELETE FROM public.dine_in_checkins c USING public.dine_in_tables t
 WHERE c.table_id=t.id AND t.seller_id=NEW.seller_id AND ((t.area='indoor' AND NOT NEW.indoor_enabled) OR (t.area='outdoor' AND NOT NEW.outdoor_enabled));
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS dine_in_revoke_area_checkin ON public.dine_in_settings;
CREATE TRIGGER dine_in_revoke_area_checkin AFTER UPDATE ON public.dine_in_settings FOR EACH ROW EXECUTE FUNCTION public.dine_in_revoke_area_checkin();

REVOKE ALL ON FUNCTION public.dine_in_checkin_available(uuid,uuid),public.dine_in_issue_checkin(uuid),public.dine_in_end_checkin(uuid),public.dine_in_owner_checkins(),public.dine_in_join_checkin(uuid,text,text,uuid),public.dine_in_guest_checkin(uuid,text,uuid),public.dine_in_revoke_table_checkin(),public.dine_in_revoke_area_checkin() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_issue_checkin(uuid),public.dine_in_end_checkin(uuid),public.dine_in_owner_checkins() TO authenticated;
GRANT EXECUTE ON FUNCTION public.dine_in_join_checkin(uuid,text,text,uuid),public.dine_in_guest_checkin(uuid,text,uuid) TO anon,authenticated;
COMMIT;
SELECT (SELECT relrowsecurity FROM pg_class WHERE oid='public.dine_in_checkins'::regclass) AS rls_enabled,
 NOT has_table_privilege('anon','public.dine_in_checkins','SELECT') AND NOT has_table_privilege('authenticated','public.dine_in_checkins','SELECT') AS secrets_private,
 NOT has_table_privilege('authenticated','public.dine_in_checkins','INSERT') AND NOT has_table_privilege('authenticated','public.dine_in_checkins','UPDATE') AND NOT has_table_privilege('anon','public.dine_in_checkins','INSERT') AS direct_writes_blocked,
 NOT has_function_privilege('anon','public.dine_in_issue_checkin(uuid)','EXECUTE') AND NOT has_function_privilege('anon','public.dine_in_end_checkin(uuid)','EXECUTE') AS guest_staff_actions_blocked,
 NOT has_function_privilege('authenticated','public.dine_in_checkin_available(uuid,uuid)','EXECUTE') AND NOT has_function_privilege('anon','public.dine_in_checkin_available(uuid,uuid)','EXECUTE') AS helper_private,
 has_function_privilege('anon','public.dine_in_join_checkin(uuid,text,text,uuid)','EXECUTE') AS guest_join_available,
 NOT public.dine_in_join_checkin('00000000-0000-0000-0000-000000000000','invalid','AAAAAAAAAAAA',gen_random_uuid()) AS invalid_join_blocked;
