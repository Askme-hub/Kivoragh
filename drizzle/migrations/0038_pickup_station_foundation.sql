
CREATE SEQUENCE IF NOT EXISTS public.pickup_station_code_seq START 1001;

CREATE TABLE public.pickup_stations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_code text NOT NULL UNIQUE DEFAULT ('KPS-' || nextval('public.pickup_station_code_seq')::text),
  owner_user_id uuid NOT NULL,
  business_name text NOT NULL CHECK (char_length(trim(business_name)) BETWEEN 2 AND 120),
  contact_phone text NOT NULL CHECK (contact_phone ~ '^0[0-9]{9}$'),
  alt_phone text CHECK (alt_phone IS NULL OR alt_phone ~ '^0[0-9]{9}$'),
  email text CHECK (email IS NULL OR email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  region text NOT NULL,
  district text NOT NULL,
  town text NOT NULL,
  community text,
  physical_address text NOT NULL CHECK (char_length(physical_address) <= 300),
  ghanapost_gps text CHECK (ghanapost_gps IS NULL OR ghanapost_gps ~ '^[A-Z]{2}-?[0-9]{3,4}-?[0-9]{3,4}$'),
  latitude numeric CHECK (latitude IS NULL OR latitude BETWEEN 4 AND 12),
  longitude numeric CHECK (longitude IS NULL OR longitude BETWEEN -4 AND 2),
  logo_url text,
  photo_urls text[] NOT NULL DEFAULT '{}' CHECK (cardinality(photo_urls) <= 10),
  opening_hours jsonb NOT NULL DEFAULT '{}'::jsonb,
  operating_days text[] NOT NULL DEFAULT '{}' CHECK (operating_days <@ ARRAY['mon','tue','wed','thu','fri','sat','sun']),
  max_parcel_capacity integer NOT NULL DEFAULT 50 CHECK (max_parcel_capacity BETWEEN 1 AND 100000),
  collection_services text[] NOT NULL DEFAULT '{}' CHECK (collection_services <@ ARRAY['parcel_collection','returns_dropoff','cod_collection','seller_dropoff']),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_review','approved','rejected','suspended')),
  review_reason text,
  suspension_reason text,
  submitted_at timestamptz,
  approved_at timestamptz,
  approved_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pickup_stations_one_open_application ON public.pickup_stations(owner_user_id) WHERE status IN ('draft','pending_review');
CREATE INDEX pickup_stations_status_idx ON public.pickup_stations(status);
GRANT SELECT ON public.pickup_stations TO authenticated;
GRANT ALL ON public.pickup_stations TO service_role;
ALTER TABLE public.pickup_stations ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.pickup_station_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id uuid NOT NULL REFERENCES public.pickup_stations(id) ON DELETE CASCADE,
  user_id uuid,
  display_name text NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 2 AND 100),
  role text NOT NULL CHECK (role IN ('owner','manager','collection_agent')),
  status text NOT NULL CHECK (status IN ('invited','pending','active','suspended','revoked')),
  invitation_hash bytea UNIQUE,
  invitation_expires_at timestamptz,
  invited_by uuid,
  accepted_at timestamptz,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (station_id, user_id)
);
CREATE UNIQUE INDEX pickup_station_one_owner ON public.pickup_station_members(station_id) WHERE role='owner' AND status<>'revoked';
CREATE INDEX pickup_station_members_user_idx ON public.pickup_station_members(user_id);
GRANT SELECT ON public.pickup_station_members TO authenticated;
GRANT ALL ON public.pickup_station_members TO service_role;
ALTER TABLE public.pickup_station_members ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.pickup_station_admin_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id uuid NOT NULL REFERENCES public.pickup_stations(id) ON DELETE RESTRICT,
  actor_id uuid,
  action text NOT NULL,
  old_status text,
  new_status text,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pickup_station_admin_log_station_idx ON public.pickup_station_admin_log(station_id, created_at DESC);
GRANT SELECT ON public.pickup_station_admin_log TO authenticated;
GRANT SELECT, INSERT ON public.pickup_station_admin_log TO service_role;
ALTER TABLE public.pickup_station_admin_log ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.seller_pickup_partnerships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  station_id uuid NOT NULL REFERENCES public.pickup_stations(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','active','rejected','suspended','terminated')),
  requested_by uuid NOT NULL,
  decided_by uuid,
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX seller_pickup_one_open ON public.seller_pickup_partnerships(seller_id, station_id) WHERE status IN ('requested','active','suspended');
CREATE INDEX seller_pickup_station_idx ON public.seller_pickup_partnerships(station_id);
GRANT SELECT ON public.seller_pickup_partnerships TO authenticated;
GRANT ALL ON public.seller_pickup_partnerships TO service_role;
ALTER TABLE public.seller_pickup_partnerships ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.pickup_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  handling_fee numeric NOT NULL DEFAULT 0 CHECK (handling_fee BETWEEN 0 AND 1000),
  holding_period_days integer NOT NULL DEFAULT 5 CHECK (holding_period_days BETWEEN 1 AND 60),
  cod_enabled boolean NOT NULL DEFAULT false,
  first_time_cod_limit numeric NOT NULL DEFAULT 0 CHECK (first_time_cod_limit BETWEEN 0 AND 100000),
  require_customer_verification boolean NOT NULL DEFAULT true,
  verification_method text NOT NULL DEFAULT 'otp' CHECK (verification_method IN ('otp','id_and_otp')),
  return_after_days integer NOT NULL DEFAULT 7 CHECK (return_after_days BETWEEN 1 AND 90),
  transport_markup_percent numeric NOT NULL DEFAULT 0 CHECK (transport_markup_percent = 0),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.pickup_settings.transport_markup_percent IS 'Always 0: transport is charged at actual cost; Kivora and sellers earn nothing on transport.';
INSERT INTO public.pickup_settings(id) VALUES (true) ON CONFLICT DO NOTHING;
GRANT SELECT ON public.pickup_settings TO authenticated;
GRANT ALL ON public.pickup_settings TO service_role;
ALTER TABLE public.pickup_settings ENABLE ROW LEVEL SECURITY;

-- Helper: caller's active membership in a station with one of the roles
CREATE OR REPLACE FUNCTION public.is_pickup_member(_station uuid, _roles text[] DEFAULT ARRAY['owner','manager','collection_agent'])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.pickup_station_members m
    WHERE m.station_id=_station AND m.user_id=auth.uid() AND m.status='active' AND m.role = ANY(_roles));
$$;
REVOKE EXECUTE ON FUNCTION public.is_pickup_member(uuid,text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_pickup_member(uuid,text[]) TO authenticated, service_role;

CREATE POLICY "pickup station read" ON public.pickup_stations FOR SELECT TO authenticated
  USING (owner_user_id=auth.uid() OR public.is_pickup_member(id) OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "pickup members read" ON public.pickup_station_members FOR SELECT TO authenticated
  USING (user_id=auth.uid() OR public.is_pickup_member(station_id, ARRAY['owner','manager']) OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "pickup log read" ON public.pickup_station_admin_log FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR EXISTS (SELECT 1 FROM public.pickup_stations s WHERE s.id=station_id AND s.owner_user_id=auth.uid()));
CREATE POLICY "partnership read" ON public.seller_pickup_partnerships FOR SELECT TO authenticated
  USING (seller_id=auth.uid() OR public.is_pickup_member(station_id, ARRAY['owner','manager']) OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "pickup settings read" ON public.pickup_settings FOR SELECT TO authenticated USING (true);

-- Immutable log
CREATE OR REPLACE FUNCTION public.pickup_log_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'Pickup station activity history cannot be changed'; END $$;
CREATE TRIGGER pickup_log_no_update BEFORE UPDATE OR DELETE ON public.pickup_station_admin_log FOR EACH ROW EXECUTE FUNCTION public.pickup_log_immutable();

-- Station status transitions
CREATE OR REPLACE FUNCTION public.guard_pickup_station() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  NEW.updated_at := now();
  IF TG_OP='UPDATE' THEN
    IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id OR NEW.station_code IS DISTINCT FROM OLD.station_code THEN
      RAISE EXCEPTION 'Station owner and code cannot be changed';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
      (OLD.status='draft' AND NEW.status='pending_review') OR
      (OLD.status='pending_review' AND NEW.status IN ('approved','rejected','draft')) OR
      (OLD.status='rejected' AND NEW.status='draft') OR
      (OLD.status='approved' AND NEW.status='suspended') OR
      (OLD.status='suspended' AND NEW.status='approved')
    ) THEN
      RAISE EXCEPTION 'Invalid station status change from % to %', OLD.status, NEW.status;
    END IF;
  ELSIF NEW.status <> 'draft' THEN
    RAISE EXCEPTION 'New station applications must start as draft';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pickup_station_guard BEFORE INSERT OR UPDATE ON public.pickup_stations FOR EACH ROW EXECUTE FUNCTION public.guard_pickup_station();

CREATE OR REPLACE FUNCTION public.guard_pickup_partnership() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status IN ('requested','active') AND NOT EXISTS (SELECT 1 FROM public.pickup_stations s WHERE s.id=NEW.station_id AND s.status='approved') THEN
    RAISE EXCEPTION 'Only approved, active pickup stations can hold partnerships';
  END IF;
  IF TG_OP='UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND NOT (
    (OLD.status='requested' AND NEW.status IN ('active','rejected','terminated')) OR
    (OLD.status='active' AND NEW.status IN ('suspended','terminated')) OR
    (OLD.status='suspended' AND NEW.status IN ('active','terminated'))
  ) THEN
    RAISE EXCEPTION 'Invalid partnership status change from % to %', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pickup_partnership_guard BEFORE INSERT OR UPDATE ON public.seller_pickup_partnerships FOR EACH ROW EXECUTE FUNCTION public.guard_pickup_partnership();

-- Applicant: save draft
CREATE OR REPLACE FUNCTION public.pickup_save_application(_station_id uuid, _data jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user uuid := auth.uid(); v_row public.pickup_stations%ROWTYPE; v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _station_id IS NOT NULL THEN
    SELECT * INTO v_row FROM public.pickup_stations WHERE id=_station_id FOR UPDATE;
    IF NOT FOUND OR v_row.owner_user_id<>v_user THEN RAISE EXCEPTION 'Application not found'; END IF;
    IF v_row.status NOT IN ('draft','rejected') THEN RAISE EXCEPTION 'Only draft or rejected applications can be edited'; END IF;
  END IF;
  IF _station_id IS NULL THEN
    INSERT INTO public.pickup_stations(owner_user_id,business_name,contact_phone,alt_phone,email,region,district,town,community,physical_address,ghanapost_gps,latitude,longitude,logo_url,photo_urls,opening_hours,operating_days,max_parcel_capacity,collection_services)
    VALUES (v_user,trim(_data->>'business_name'),_data->>'contact_phone',nullif(_data->>'alt_phone',''),nullif(_data->>'email',''),_data->>'region',_data->>'district',_data->>'town',nullif(_data->>'community',''),_data->>'physical_address',upper(nullif(_data->>'ghanapost_gps','')),(_data->>'latitude')::numeric,(_data->>'longitude')::numeric,nullif(_data->>'logo_url',''),
      COALESCE(ARRAY(SELECT jsonb_array_elements_text(_data->'photo_urls')),'{}'),COALESCE(_data->'opening_hours','{}'::jsonb),COALESCE(ARRAY(SELECT jsonb_array_elements_text(_data->'operating_days')),'{}'),COALESCE((_data->>'max_parcel_capacity')::int,50),COALESCE(ARRAY(SELECT jsonb_array_elements_text(_data->'collection_services')),'{}'))
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.pickup_stations SET business_name=trim(_data->>'business_name'),contact_phone=_data->>'contact_phone',alt_phone=nullif(_data->>'alt_phone',''),email=nullif(_data->>'email',''),region=_data->>'region',district=_data->>'district',town=_data->>'town',community=nullif(_data->>'community',''),physical_address=_data->>'physical_address',ghanapost_gps=upper(nullif(_data->>'ghanapost_gps','')),latitude=(_data->>'latitude')::numeric,longitude=(_data->>'longitude')::numeric,logo_url=nullif(_data->>'logo_url',''),
      photo_urls=COALESCE(ARRAY(SELECT jsonb_array_elements_text(_data->'photo_urls')),'{}'),opening_hours=COALESCE(_data->'opening_hours','{}'::jsonb),operating_days=COALESCE(ARRAY(SELECT jsonb_array_elements_text(_data->'operating_days')),'{}'),max_parcel_capacity=COALESCE((_data->>'max_parcel_capacity')::int,50),collection_services=COALESCE(ARRAY(SELECT jsonb_array_elements_text(_data->'collection_services')),'{}'),
      status='draft'
    WHERE id=_station_id RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.pickup_submit_application(_station_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_row public.pickup_stations%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.pickup_stations WHERE id=_station_id FOR UPDATE;
  IF NOT FOUND OR v_row.owner_user_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Application not found'; END IF;
  IF cardinality(v_row.operating_days)=0 OR cardinality(v_row.collection_services)=0 THEN RAISE EXCEPTION 'Add operating days and collection services before submitting'; END IF;
  UPDATE public.pickup_stations SET status='pending_review', submitted_at=now(), review_reason=NULL WHERE id=_station_id;
  INSERT INTO public.pickup_station_admin_log(station_id,actor_id,action,old_status,new_status) VALUES (_station_id,auth.uid(),'submitted',v_row.status,'pending_review');
END $$;

-- Admin review
CREATE OR REPLACE FUNCTION public.pickup_admin_review(_station_id uuid, _action text, _reason text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_row public.pickup_stations%ROWTYPE; v_new text; v_name text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator required'; END IF;
  v_new := CASE _action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' WHEN 'suspend' THEN 'suspended' WHEN 'reactivate' THEN 'approved' ELSE NULL END;
  IF v_new IS NULL THEN RAISE EXCEPTION 'Unknown action'; END IF;
  IF _action IN ('reject','suspend') AND char_length(trim(COALESCE(_reason,''))) < 5 THEN RAISE EXCEPTION 'A reason is required'; END IF;
  SELECT * INTO v_row FROM public.pickup_stations WHERE id=_station_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station not found'; END IF;
  IF (_action='approve' AND v_row.status<>'pending_review') OR (_action='reactivate' AND v_row.status<>'suspended') THEN RAISE EXCEPTION 'Action not allowed for status %', v_row.status; END IF;
  UPDATE public.pickup_stations SET status=v_new,
    review_reason=CASE WHEN _action IN ('approve','reject') THEN _reason ELSE review_reason END,
    suspension_reason=CASE WHEN _action='suspend' THEN _reason WHEN _action='reactivate' THEN NULL ELSE suspension_reason END,
    approved_at=CASE WHEN _action='approve' THEN now() ELSE approved_at END,
    approved_by=CASE WHEN _action='approve' THEN auth.uid() ELSE approved_by END
  WHERE id=_station_id;
  IF _action='approve' THEN
    SELECT COALESCE(display_name,'Station owner') INTO v_name FROM public.profiles WHERE id=v_row.owner_user_id;
    INSERT INTO public.pickup_station_members(station_id,user_id,display_name,role,status,approved_at,accepted_at)
    VALUES (_station_id,v_row.owner_user_id,COALESCE(left(v_name,100),'Station owner'),'owner','active',now(),now())
    ON CONFLICT (station_id,user_id) DO UPDATE SET role='owner',status='active',updated_at=now();
  ELSIF _action='suspend' THEN
    UPDATE public.seller_pickup_partnerships SET status='suspended',decided_by=auth.uid(),decided_at=now() WHERE station_id=_station_id AND status='active';
    UPDATE public.seller_pickup_partnerships SET status='terminated',decided_by=auth.uid(),decided_at=now(),note='Station suspended' WHERE station_id=_station_id AND status='requested';
  END IF;
  INSERT INTO public.pickup_station_admin_log(station_id,actor_id,action,old_status,new_status,reason) VALUES (_station_id,auth.uid(),_action,v_row.status,v_new,_reason);
  RETURN v_new;
END $$;

-- Staff invitations
CREATE OR REPLACE FUNCTION public.pickup_create_member_invite(_station_id uuid, _name text, _role text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_token text; v_id uuid; v_exp timestamptz := clock_timestamp()+interval '48 hours';
BEGIN
  IF _role NOT IN ('manager','collection_agent') THEN RAISE EXCEPTION 'Invalid role'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pickup_stations WHERE id=_station_id AND status='approved') THEN RAISE EXCEPTION 'Station is not active'; END IF;
  IF NOT (public.is_pickup_member(_station_id, ARRAY['owner']) OR (_role='collection_agent' AND public.is_pickup_member(_station_id, ARRAY['manager']))) THEN
    RAISE EXCEPTION 'Not allowed to invite this role';
  END IF;
  IF _name IS NULL OR char_length(trim(_name)) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'Enter a valid name'; END IF;
  v_token := replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  INSERT INTO public.pickup_station_members(station_id,display_name,role,status,invitation_hash,invitation_expires_at,invited_by)
  VALUES (_station_id,trim(_name),_role,'invited',sha256(convert_to(v_token,'UTF8')),v_exp,auth.uid()) RETURNING id INTO v_id;
  RETURN jsonb_build_object('member_id',v_id,'invitation_token',v_token,'expires_at',v_exp,'role',_role);
END $$;

CREATE OR REPLACE FUNCTION public.pickup_accept_invite(_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user uuid := auth.uid(); v_m public.pickup_station_members%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to accept the invitation'; END IF;
  IF _token IS NULL OR _token !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid invitation'; END IF;
  SELECT * INTO v_m FROM public.pickup_station_members WHERE invitation_hash=sha256(convert_to(_token,'UTF8')) FOR UPDATE;
  IF NOT FOUND OR v_m.status<>'invited' OR v_m.invitation_expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Invitation is invalid, expired or already used'; END IF;
  IF EXISTS (SELECT 1 FROM public.pickup_station_members WHERE station_id=v_m.station_id AND user_id=v_user) THEN RAISE EXCEPTION 'You already have a membership for this station'; END IF;
  UPDATE public.pickup_station_members SET user_id=v_user,status='pending',invitation_hash=NULL,accepted_at=now(),updated_at=now() WHERE id=v_m.id;
  RETURN jsonb_build_object('member_id',v_m.id,'station_id',v_m.station_id,'status','pending');
END $$;

CREATE OR REPLACE FUNCTION public.pickup_manage_member(_member_id uuid, _action text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_m public.pickup_station_members%ROWTYPE; v_new text;
BEGIN
  SELECT * INTO v_m FROM public.pickup_station_members WHERE id=_member_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Member not found'; END IF;
  IF v_m.role='owner' THEN RAISE EXCEPTION 'Station owner membership is managed by administrators'; END IF;
  IF v_m.user_id = auth.uid() THEN RAISE EXCEPTION 'You cannot change your own membership'; END IF;
  IF NOT (public.is_pickup_member(v_m.station_id, ARRAY['owner']) OR (v_m.role='collection_agent' AND public.is_pickup_member(v_m.station_id, ARRAY['manager']))) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  v_new := CASE
    WHEN _action='approve' AND v_m.status='pending' THEN 'active'
    WHEN _action='suspend' AND v_m.status='active' THEN 'suspended'
    WHEN _action='restore' AND v_m.status='suspended' THEN 'active'
    WHEN _action='revoke' AND v_m.status<>'revoked' THEN 'revoked'
    ELSE NULL END;
  IF v_new IS NULL THEN RAISE EXCEPTION 'Action not allowed for status %', v_m.status; END IF;
  UPDATE public.pickup_station_members SET status=v_new,invitation_hash=NULL,approved_at=CASE WHEN _action='approve' THEN now() ELSE approved_at END,updated_at=now() WHERE id=_member_id;
  RETURN v_new;
END $$;

-- Partnerships
CREATE OR REPLACE FUNCTION public.pickup_request_partnership(_station_id uuid, _note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.seller_profiles WHERE user_id=auth.uid() AND status='approved') THEN
    RAISE EXCEPTION 'Approved seller required';
  END IF;
  IF EXISTS (SELECT 1 FROM public.seller_pickup_partnerships WHERE seller_id=auth.uid() AND station_id=_station_id AND status IN ('requested','active','suspended')) THEN
    RAISE EXCEPTION 'A partnership with this station already exists';
  END IF;
  INSERT INTO public.seller_pickup_partnerships(seller_id,station_id,requested_by,note) VALUES (auth.uid(),_station_id,auth.uid(),left(_note,500)) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.pickup_decide_partnership(_id uuid, _action text, _note text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_p public.seller_pickup_partnerships%ROWTYPE; v_new text; v_station_side boolean; v_seller_side boolean;
BEGIN
  SELECT * INTO v_p FROM public.seller_pickup_partnerships WHERE id=_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Partnership not found'; END IF;
  v_station_side := public.is_pickup_member(v_p.station_id, ARRAY['owner','manager']);
  v_seller_side := v_p.seller_id = auth.uid();
  v_new := CASE _action WHEN 'accept' THEN 'active' WHEN 'reject' THEN 'rejected' WHEN 'suspend' THEN 'suspended' WHEN 'resume' THEN 'active' WHEN 'terminate' THEN 'terminated' ELSE NULL END;
  IF v_new IS NULL THEN RAISE EXCEPTION 'Unknown action'; END IF;
  IF NOT (v_station_side OR (v_seller_side AND _action='terminate') OR public.has_role(auth.uid(),'admin')) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF _action='accept' AND v_p.status<>'requested' THEN RAISE EXCEPTION 'Only requests can be accepted'; END IF;
  IF _action='resume' AND v_p.status<>'suspended' THEN RAISE EXCEPTION 'Only suspended partnerships can resume'; END IF;
  UPDATE public.seller_pickup_partnerships SET status=v_new,decided_by=auth.uid(),decided_at=now(),note=COALESCE(left(_note,500),note) WHERE id=_id;
  RETURN v_new;
END $$;

-- Admin settings
CREATE OR REPLACE FUNCTION public.pickup_update_settings(_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator required'; END IF;
  UPDATE public.pickup_settings SET
    handling_fee=COALESCE((_data->>'handling_fee')::numeric,handling_fee),
    holding_period_days=COALESCE((_data->>'holding_period_days')::int,holding_period_days),
    cod_enabled=COALESCE((_data->>'cod_enabled')::boolean,cod_enabled),
    first_time_cod_limit=COALESCE((_data->>'first_time_cod_limit')::numeric,first_time_cod_limit),
    require_customer_verification=COALESCE((_data->>'require_customer_verification')::boolean,require_customer_verification),
    verification_method=COALESCE(_data->>'verification_method',verification_method),
    return_after_days=COALESCE((_data->>'return_after_days')::int,return_after_days),
    updated_by=auth.uid(), updated_at=now()
  WHERE id;
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['pickup_save_application(uuid,jsonb)','pickup_submit_application(uuid)','pickup_admin_review(uuid,text,text)','pickup_create_member_invite(uuid,text,text)','pickup_accept_invite(text)','pickup_manage_member(uuid,text)','pickup_request_partnership(uuid,text)','pickup_decide_partnership(uuid,text,text)','pickup_update_settings(jsonb)'] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_log_immutable() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_pickup_station() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_pickup_partnership() FROM PUBLIC, anon, authenticated;
