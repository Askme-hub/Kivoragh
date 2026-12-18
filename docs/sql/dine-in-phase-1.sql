-- Kivora Dine-In phase 1: opt-in service settings, private table management,
-- revocable QR identifiers, and public menu lookup only. No orders or payments.
BEGIN;
CREATE TABLE IF NOT EXISTS public.dine_in_settings(
 seller_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 indoor_enabled boolean NOT NULL DEFAULT false,
 outdoor_enabled boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.dine_in_tables(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 seller_id uuid NOT NULL REFERENCES public.dine_in_settings(seller_id) ON DELETE CASCADE,
 label text NOT NULL CHECK(char_length(btrim(label)) BETWEEN 1 AND 40 AND label !~ '[[:cntrl:]]'),
 area text NOT NULL CHECK(area IN ('indoor','outdoor')),
 section text NOT NULL DEFAULT '' CHECK(char_length(section)<=60 AND section !~ '[[:cntrl:]]'),
 active boolean NOT NULL DEFAULT true,
 qr_token uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS dine_in_unique_table_label ON public.dine_in_tables(seller_id,lower(btrim(label)));
ALTER TABLE public.dine_in_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dine_in_tables ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dine_in_settings,public.dine_in_tables FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.dine_in_settings,public.dine_in_tables TO authenticated;
DROP POLICY IF EXISTS dine_in_settings_owner_read ON public.dine_in_settings;
CREATE POLICY dine_in_settings_owner_read ON public.dine_in_settings FOR SELECT TO authenticated USING (seller_id=auth.uid());
DROP POLICY IF EXISTS dine_in_tables_owner_read ON public.dine_in_tables;
CREATE POLICY dine_in_tables_owner_read ON public.dine_in_tables FOR SELECT TO authenticated USING (seller_id=auth.uid());

CREATE OR REPLACE FUNCTION public.dine_in_save_services(_indoor boolean,_outdoor boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid:=auth.uid();
BEGIN
 IF uid IS NULL OR _indoor IS NULL OR _outdoor IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.seller_profiles s JOIN public.food_seller_settings f ON f.seller_id=s.user_id
  WHERE s.user_id=uid AND s.status='approved' AND f.is_food_seller
 ) THEN RAISE EXCEPTION 'Approved food seller required'; END IF;
 INSERT INTO public.dine_in_settings(seller_id,indoor_enabled,outdoor_enabled) VALUES(uid,_indoor,_outdoor)
 ON CONFLICT(seller_id) DO UPDATE SET indoor_enabled=excluded.indoor_enabled,outdoor_enabled=excluded.outdoor_enabled,updated_at=now();
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_save_table(_id uuid,_label text,_area text,_section text,_active boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid:=auth.uid();
DECLARE settings public.dine_in_settings%ROWTYPE;
DECLARE result uuid;
BEGIN
 IF uid IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.seller_profiles s JOIN public.food_seller_settings f ON f.seller_id=s.user_id
  WHERE s.user_id=uid AND s.status='approved' AND f.is_food_seller
 ) THEN RAISE EXCEPTION 'Approved food seller required'; END IF;
 IF _label IS NULL OR char_length(btrim(_label)) NOT BETWEEN 1 AND 40 OR _label ~ '[[:cntrl:]]'
  OR _area IS NULL OR _area NOT IN ('indoor','outdoor') OR _section IS NULL
  OR char_length(btrim(_section))>60 OR _section ~ '[[:cntrl:]]' OR _active IS NULL
 THEN RAISE EXCEPTION 'Invalid table details'; END IF;
 SELECT * INTO settings FROM public.dine_in_settings WHERE seller_id=uid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Save dining services first'; END IF;
 IF _active AND NOT ((_area='indoor' AND settings.indoor_enabled) OR (_area='outdoor' AND settings.outdoor_enabled))
 THEN RAISE EXCEPTION 'Enable this dining area before activating the table'; END IF;
 IF _id IS NULL THEN
  IF (SELECT count(*) FROM public.dine_in_tables WHERE seller_id=uid)>=200
  THEN RAISE EXCEPTION 'Table limit reached'; END IF;
  INSERT INTO public.dine_in_tables(seller_id,label,area,section,active)
   VALUES(uid,btrim(_label),_area,btrim(_section),_active) RETURNING id INTO result;
 ELSE
  UPDATE public.dine_in_tables SET label=btrim(_label),area=_area,section=btrim(_section),active=_active,updated_at=now()
   WHERE id=_id AND seller_id=uid RETURNING id INTO result;
  IF result IS NULL THEN RAISE EXCEPTION 'Table not found'; END IF;
 END IF;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_rotate_table_code(_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid:=auth.uid();
BEGIN
 IF uid IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.seller_profiles s JOIN public.food_seller_settings f ON f.seller_id=s.user_id
  WHERE s.user_id=uid AND s.status='approved' AND f.is_food_seller
 ) THEN RAISE EXCEPTION 'Approved food seller required'; END IF;
 UPDATE public.dine_in_tables SET qr_token=gen_random_uuid(),updated_at=now() WHERE id=_id AND seller_id=uid;
 IF NOT FOUND THEN RAISE EXCEPTION 'Table not found'; END IF;
 RETURN true;
END $$;

-- A printed code identifies the public menu context. It is NOT proof of
-- physical presence and cannot authorize an order, session or payment.
CREATE OR REPLACE FUNCTION public.dine_in_resolve_table(_token uuid,_slug text)
RETURNS TABLE(table_label text,area text,section text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT t.label,t.area,t.section FROM public.dine_in_tables t
 JOIN public.dine_in_settings d ON d.seller_id=t.seller_id
 JOIN public.seller_profiles s ON s.user_id=t.seller_id
 JOIN public.food_seller_settings f ON f.seller_id=t.seller_id
 WHERE t.qr_token=_token AND s.slug=_slug AND s.status='approved' AND f.is_food_seller
 AND t.active AND ((t.area='indoor' AND d.indoor_enabled) OR (t.area='outdoor' AND d.outdoor_enabled))
 LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.dine_in_save_services(boolean,boolean),public.dine_in_save_table(uuid,text,text,text,boolean),public.dine_in_rotate_table_code(uuid),public.dine_in_resolve_table(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_save_services(boolean,boolean),public.dine_in_save_table(uuid,text,text,text,boolean),public.dine_in_rotate_table_code(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dine_in_resolve_table(uuid,text) TO anon,authenticated;
COMMIT;

-- Read-only verification: every result should be true. No restaurant enabled.
SELECT
 (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.dine_in_settings'::regclass,'public.dine_in_tables'::regclass)) AS rls_enabled,
 NOT has_table_privilege('anon','public.dine_in_tables','SELECT') AND NOT has_table_privilege('anon','public.dine_in_settings','SELECT') AS guests_cannot_list_tables,
 NOT has_table_privilege('authenticated','public.dine_in_tables','INSERT') AND NOT has_table_privilege('authenticated','public.dine_in_tables','UPDATE') AND NOT has_table_privilege('authenticated','public.dine_in_settings','UPDATE') AS direct_writes_blocked,
 NOT has_function_privilege('anon','public.dine_in_save_services(boolean,boolean)','EXECUTE') AND NOT has_function_privilege('anon','public.dine_in_save_table(uuid,text,text,text,boolean)','EXECUTE') AND NOT has_function_privilege('anon','public.dine_in_rotate_table_code(uuid)','EXECUTE') AS guest_management_blocked,
 has_function_privilege('authenticated','public.dine_in_save_table(uuid,text,text,text,boolean)','EXECUTE') AS owner_management_available,
 has_function_privilege('anon','public.dine_in_resolve_table(uuid,text)','EXECUTE') AS public_menu_lookup_available,
 NOT EXISTS(SELECT 1 FROM public.dine_in_resolve_table('00000000-0000-0000-0000-000000000000','invalid')) AS invalid_code_blocked;
