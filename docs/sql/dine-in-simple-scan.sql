-- Dine-in simplified scan check-in. Keep printed QR assets and all existing payment gates.
BEGIN;
ALTER TABLE public.dine_in_checkins ADD COLUMN IF NOT EXISTS scan_open boolean NOT NULL DEFAULT false;
-- Preserve the legacy code entry path for old clients, with strict separation.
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
 INSERT INTO public.dine_in_checkins(table_id,qr_token,invite_hash,invite_expires,scan_open)
 VALUES(t.id,t.qr_token,sha256(convert_to(code,'UTF8')),now()+interval '10 minutes',false)
 ON CONFLICT(table_id) DO UPDATE SET qr_token=excluded.qr_token,invite_hash=excluded.invite_hash,
 invite_expires=excluded.invite_expires,attempts=0,guest_hash=NULL,session_expires=NULL,scan_open=false;
 RETURN code;
END $$;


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
 IF c.scan_open OR c.invite_hash IS NULL OR c.invite_expires<=now() OR c.attempts>=8 THEN RETURN false; END IF;
 IF c.invite_hash<>sha256(convert_to(_code,'UTF8')) THEN
  UPDATE public.dine_in_checkins SET attempts=attempts+1 WHERE table_id=t.id;
  RETURN false;
 END IF;
 UPDATE public.dine_in_checkins SET guest_hash=h,invite_hash=NULL,session_expires=now()+interval '4 hours' WHERE table_id=t.id;
 RETURN true;
END $$;


CREATE OR REPLACE FUNCTION public.dine_in_open_scan(_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 -- Existing owner validation, same locking and unpaid-table guard. The generated
 -- secret is never exposed to the browser in scan mode.
 PERFORM public.dine_in_issue_checkin(_id);
 UPDATE public.dine_in_checkins SET scan_open=true,invite_expires=now()+interval '3 minutes' WHERE table_id=_id;
 RETURN FOUND;
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_join_scan(_token uuid,_slug text,_secret uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t public.dine_in_tables%ROWTYPE;DECLARE c public.dine_in_checkins%ROWTYPE;DECLARE h bytea;
BEGIN
 IF _token IS NULL OR _secret IS NULL OR _secret='00000000-0000-0000-0000-000000000000' OR _slug IS NULL OR char_length(_slug)>200 THEN RETURN false; END IF;
 SELECT t0.* INTO t FROM public.dine_in_tables t0 JOIN public.seller_profiles s ON s.user_id=t0.seller_id WHERE t0.qr_token=_token AND s.slug=_slug;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=t.seller_id FOR UPDATE;
 SELECT t0.* INTO t FROM public.dine_in_tables t0 WHERE t0.id=t.id AND t0.qr_token=_token FOR UPDATE;
 IF NOT FOUND OR NOT public.dine_in_checkin_available(t.id,_token) OR NOT EXISTS(SELECT 1 FROM public.seller_profiles WHERE user_id=t.seller_id AND slug=_slug) THEN RETURN false; END IF;
 SELECT * INTO c FROM public.dine_in_checkins WHERE table_id=t.id AND qr_token=_token;
 IF NOT FOUND THEN RETURN false; END IF;
 h:=sha256(convert_to(_secret::text,'UTF8'));
 -- Same device can safely resume, another device cannot take over.
 IF c.guest_hash IS NOT NULL THEN RETURN c.guest_hash=h AND c.session_expires>now(); END IF;
 IF NOT c.scan_open OR c.invite_hash IS NULL OR c.invite_expires<=now() OR c.attempts>=8 THEN RETURN false; END IF;
 UPDATE public.dine_in_checkins SET guest_hash=h,invite_hash=NULL,scan_open=false,session_expires=now()+interval '4 hours' WHERE table_id=t.id;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.dine_in_open_scan(uuid),public.dine_in_join_scan(uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_open_scan(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dine_in_join_scan(uuid,text,uuid) TO anon,authenticated;
COMMIT;
SELECT (SELECT relrowsecurity FROM pg_class WHERE oid='public.dine_in_checkins'::regclass) AS rls_enabled,
 NOT has_table_privilege('anon','public.dine_in_checkins','SELECT') AND NOT has_table_privilege('authenticated','public.dine_in_checkins','UPDATE') AS checkins_private,
 NOT has_function_privilege('anon','public.dine_in_open_scan(uuid)','EXECUTE') AS guest_open_blocked,
 has_function_privilege('authenticated','public.dine_in_open_scan(uuid)','EXECUTE') AS owner_open_available,
 has_function_privilege('anon','public.dine_in_join_scan(uuid,text,uuid)','EXECUTE') AS guest_scan_available,
 NOT public.dine_in_join_scan(gen_random_uuid(),'invalid',gen_random_uuid()) AS invalid_scan_blocked,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled OR momo_enabled OR sms_enabled) AS live_still_disabled;
