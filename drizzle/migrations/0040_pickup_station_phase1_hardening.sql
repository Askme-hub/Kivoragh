
-- 1. Operator helper: active member of an APPROVED station
CREATE OR REPLACE FUNCTION public.is_pickup_operator(_station uuid, _roles text[] DEFAULT ARRAY['owner','manager','collection_agent'])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT 1 FROM public.pickup_station_members m JOIN public.pickup_stations s ON s.id=m.station_id
    WHERE m.station_id=_station AND m.user_id=auth.uid() AND m.status='active' AND m.role=ANY(_roles) AND s.status='approved');
$$;
REVOKE EXECUTE ON FUNCTION public.is_pickup_operator(uuid,text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_pickup_operator(uuid,text[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_approved_seller(_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT 1 FROM public.seller_profiles WHERE user_id=_uid AND status='approved');
$$;
REVOKE EXECUTE ON FUNCTION public.is_approved_seller(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_approved_seller(uuid) TO service_role;

-- 9. Input validation
ALTER TABLE public.pickup_stations
  ADD CONSTRAINT pickup_stations_region_len CHECK (char_length(trim(region)) BETWEEN 2 AND 60),
  ADD CONSTRAINT pickup_stations_district_len CHECK (char_length(trim(district)) BETWEEN 2 AND 80),
  ADD CONSTRAINT pickup_stations_town_len CHECK (char_length(trim(town)) BETWEEN 2 AND 80),
  ADD CONSTRAINT pickup_stations_community_len CHECK (community IS NULL OR char_length(community) <= 80),
  ADD CONSTRAINT pickup_stations_address_min CHECK (char_length(trim(physical_address)) >= 3),
  ADD CONSTRAINT pickup_stations_hours_object CHECK (jsonb_typeof(opening_hours)='object'),
  ADD CONSTRAINT pickup_stations_reason_len CHECK ((review_reason IS NULL OR char_length(review_reason)<=500) AND (suspension_reason IS NULL OR char_length(suspension_reason)<=500));
ALTER TABLE public.pickup_station_admin_log ADD CONSTRAINT pickup_log_reason_len CHECK (reason IS NULL OR char_length(reason)<=500);

-- 9. Immutable log: also block TRUNCATE
CREATE TRIGGER pickup_log_no_truncate BEFORE TRUNCATE ON public.pickup_station_admin_log FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_log_immutable();
REVOKE TRUNCATE ON public.pickup_station_admin_log FROM service_role;

-- 9. Hide invitation hashes from clients (column-level grant)
REVOKE SELECT ON public.pickup_station_members FROM authenticated;
GRANT SELECT (id,station_id,user_id,display_name,role,status,invitation_expires_at,invited_by,accepted_at,approved_at,created_at,updated_at) ON public.pickup_station_members TO authenticated;

-- 6. Settings: admins only
DROP POLICY IF EXISTS "pickup settings read" ON public.pickup_settings;
CREATE POLICY "pickup settings admin read" ON public.pickup_settings FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));

-- 1/3. Member guard: activating or pending membership requires an approved station (station locked first)
CREATE OR REPLACE FUNCTION public.guard_pickup_member() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status IN ('invited','pending','active') AND (TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
    PERFORM 1 FROM public.pickup_stations WHERE id=NEW.station_id AND status='approved' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Station is not active'; END IF;
  END IF;
  IF TG_OP='UPDATE' AND (NEW.station_id IS DISTINCT FROM OLD.station_id OR (OLD.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id)) THEN
    RAISE EXCEPTION 'Membership station and user cannot be changed';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_pickup_member() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER pickup_member_guard BEFORE INSERT OR UPDATE ON public.pickup_station_members FOR EACH ROW EXECUTE FUNCTION public.guard_pickup_member();

-- 3/4. Partnership guard: lock station, require approved seller for activation
CREATE OR REPLACE FUNCTION public.guard_pickup_partnership() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status IN ('requested','active') AND (TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
    PERFORM 1 FROM public.pickup_stations s WHERE s.id=NEW.station_id AND s.status='approved' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Only approved, active pickup stations can hold partnerships'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.seller_profiles WHERE user_id=NEW.seller_id AND status='approved') THEN
      RAISE EXCEPTION 'Only approved sellers can hold pickup partnerships';
    END IF;
  END IF;
  IF TG_OP='UPDATE' AND (NEW.seller_id IS DISTINCT FROM OLD.seller_id OR NEW.station_id IS DISTINCT FROM OLD.station_id) THEN
    RAISE EXCEPTION 'Partnership parties cannot be changed';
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
REVOKE EXECUTE ON FUNCTION public.guard_pickup_partnership() FROM PUBLIC, anon, authenticated;

-- 7. Submission: only drafts, with required info
CREATE OR REPLACE FUNCTION public.pickup_submit_application(_station_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_row public.pickup_stations%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO v_row FROM public.pickup_stations WHERE id=_station_id FOR UPDATE;
  IF NOT FOUND OR v_row.owner_user_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Application not found'; END IF;
  IF v_row.status<>'draft' THEN RAISE EXCEPTION 'Only draft applications can be submitted'; END IF;
  IF cardinality(v_row.operating_days)=0 OR cardinality(v_row.collection_services)=0 THEN RAISE EXCEPTION 'Add operating days and collection services before submitting'; END IF;
  IF v_row.opening_hours='{}'::jsonb THEN RAISE EXCEPTION 'Add opening hours before submitting'; END IF;
  UPDATE public.pickup_stations SET status='pending_review', submitted_at=now(), review_reason=NULL WHERE id=_station_id;
  INSERT INTO public.pickup_station_admin_log(station_id,actor_id,action,old_status,new_status) VALUES (_station_id,auth.uid(),'submitted',v_row.status,'pending_review');
END $$;

-- 7. Admin review: strict source states; station locked before partnerships
CREATE OR REPLACE FUNCTION public.pickup_admin_review(_station_id uuid, _action text, _reason text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_row public.pickup_stations%ROWTYPE; v_new text; v_name text; v_from text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator required'; END IF;
  v_new := CASE _action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' WHEN 'suspend' THEN 'suspended' WHEN 'reactivate' THEN 'approved' ELSE NULL END;
  v_from := CASE _action WHEN 'approve' THEN 'pending_review' WHEN 'reject' THEN 'pending_review' WHEN 'suspend' THEN 'approved' WHEN 'reactivate' THEN 'suspended' END;
  IF v_new IS NULL THEN RAISE EXCEPTION 'Unknown action'; END IF;
  IF _action IN ('reject','suspend') AND char_length(trim(COALESCE(_reason,''))) < 5 THEN RAISE EXCEPTION 'A reason is required'; END IF;
  IF _reason IS NOT NULL AND char_length(_reason) > 500 THEN RAISE EXCEPTION 'Reason is too long'; END IF;
  SELECT * INTO v_row FROM public.pickup_stations WHERE id=_station_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station not found'; END IF;
  IF v_row.status<>v_from THEN RAISE EXCEPTION 'Action not allowed for status %', v_row.status; END IF;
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
    UPDATE public.pickup_station_members SET status='revoked',invitation_hash=NULL WHERE station_id=_station_id AND status='invited';
  END IF;
  INSERT INTO public.pickup_station_admin_log(station_id,actor_id,action,old_status,new_status,reason) VALUES (_station_id,auth.uid(),_action,v_row.status,v_new,_reason);
  RETURN v_new;
END $$;

-- 1. Invitations: operator on approved station, station locked first
CREATE OR REPLACE FUNCTION public.pickup_create_member_invite(_station_id uuid, _name text, _role text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_token text; v_id uuid; v_exp timestamptz := clock_timestamp()+interval '48 hours';
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _role NOT IN ('manager','collection_agent') THEN RAISE EXCEPTION 'Invalid role'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=_station_id AND status='approved' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station is not active'; END IF;
  IF NOT (public.is_pickup_operator(_station_id, ARRAY['owner']) OR (_role='collection_agent' AND public.is_pickup_operator(_station_id, ARRAY['manager']))) THEN
    RAISE EXCEPTION 'Not allowed to invite this role';
  END IF;
  IF _name IS NULL OR char_length(trim(_name)) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'Enter a valid name'; END IF;
  v_token := replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  INSERT INTO public.pickup_station_members(station_id,display_name,role,status,invitation_hash,invitation_expires_at,invited_by)
  VALUES (_station_id,trim(_name),_role,'invited',sha256(convert_to(v_token,'UTF8')),v_exp,auth.uid()) RETURNING id INTO v_id;
  RETURN jsonb_build_object('member_id',v_id,'invitation_token',v_token,'expires_at',v_exp,'role',_role);
END $$;

-- 1/3/8. Accept: lock station then member; re-invite of revoked user reuses their row (stays pending until approved)
CREATE OR REPLACE FUNCTION public.pickup_accept_invite(_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user uuid := auth.uid(); v_station uuid; v_m public.pickup_station_members%ROWTYPE; v_old public.pickup_station_members%ROWTYPE; v_hash bytea;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to accept the invitation'; END IF;
  IF _token IS NULL OR _token !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid invitation'; END IF;
  v_hash := sha256(convert_to(_token,'UTF8'));
  SELECT station_id INTO v_station FROM public.pickup_station_members WHERE invitation_hash=v_hash;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation is invalid, expired or already used'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=v_station AND status='approved' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station is not active'; END IF;
  SELECT * INTO v_m FROM public.pickup_station_members WHERE invitation_hash=v_hash FOR UPDATE;
  IF NOT FOUND OR v_m.status<>'invited' OR v_m.invitation_expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Invitation is invalid, expired or already used'; END IF;
  SELECT * INTO v_old FROM public.pickup_station_members WHERE station_id=v_m.station_id AND user_id=v_user FOR UPDATE;
  IF FOUND THEN
    IF v_old.status<>'revoked' OR v_old.role='owner' THEN RAISE EXCEPTION 'You already have a membership for this station'; END IF;
    DELETE FROM public.pickup_station_members WHERE id=v_m.id;
    UPDATE public.pickup_station_members SET status='pending',role=v_m.role,display_name=v_m.display_name,invited_by=v_m.invited_by,
      invitation_hash=NULL,invitation_expires_at=NULL,accepted_at=now(),approved_at=NULL WHERE id=v_old.id;
    RETURN jsonb_build_object('member_id',v_old.id,'station_id',v_m.station_id,'status','pending');
  END IF;
  UPDATE public.pickup_station_members SET user_id=v_user,status='pending',invitation_hash=NULL,accepted_at=now() WHERE id=v_m.id;
  RETURN jsonb_build_object('member_id',v_m.id,'station_id',v_m.station_id,'status','pending');
END $$;

-- 1. Manage: approve/restore only on approved station by operators; suspend/revoke also by owner of suspended station
CREATE OR REPLACE FUNCTION public.pickup_manage_member(_member_id uuid, _action text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_station uuid; v_m public.pickup_station_members%ROWTYPE; v_new text; v_allowed boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT station_id INTO v_station FROM public.pickup_station_members WHERE id=_member_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Member not found'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=v_station FOR SHARE;
  SELECT * INTO v_m FROM public.pickup_station_members WHERE id=_member_id FOR UPDATE;
  IF v_m.role='owner' THEN RAISE EXCEPTION 'Station owner membership is managed by administrators'; END IF;
  IF v_m.user_id = auth.uid() THEN RAISE EXCEPTION 'You cannot change your own membership'; END IF;
  IF _action IN ('approve','restore') THEN
    v_allowed := public.is_pickup_operator(v_m.station_id, ARRAY['owner']) OR (v_m.role='collection_agent' AND public.is_pickup_operator(v_m.station_id, ARRAY['manager']));
  ELSE
    v_allowed := public.is_pickup_member(v_m.station_id, ARRAY['owner']) OR (v_m.role='collection_agent' AND public.is_pickup_operator(v_m.station_id, ARRAY['manager']));
  END IF;
  IF NOT v_allowed THEN RAISE EXCEPTION 'Not allowed'; END IF;
  v_new := CASE
    WHEN _action='approve' AND v_m.status='pending' THEN 'active'
    WHEN _action='suspend' AND v_m.status='active' THEN 'suspended'
    WHEN _action='restore' AND v_m.status='suspended' THEN 'active'
    WHEN _action='revoke' AND v_m.status<>'revoked' THEN 'revoked'
    ELSE NULL END;
  IF v_new IS NULL THEN RAISE EXCEPTION 'Action not allowed for status %', v_m.status; END IF;
  UPDATE public.pickup_station_members SET status=v_new,invitation_hash=NULL,approved_at=CASE WHEN _action='approve' THEN now() ELSE approved_at END WHERE id=_member_id;
  RETURN v_new;
END $$;

-- 3/4. Partnerships
CREATE OR REPLACE FUNCTION public.pickup_request_partnership(_station_id uuid, _note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_approved_seller(auth.uid()) THEN RAISE EXCEPTION 'Approved seller required'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=_station_id AND status='approved' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station is not available'; END IF;
  IF EXISTS (SELECT 1 FROM public.seller_pickup_partnerships WHERE seller_id=auth.uid() AND station_id=_station_id AND status IN ('requested','active','suspended')) THEN
    RAISE EXCEPTION 'A partnership with this station already exists';
  END IF;
  INSERT INTO public.seller_pickup_partnerships(seller_id,station_id,requested_by,note) VALUES (auth.uid(),_station_id,auth.uid(),left(_note,500)) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.pickup_decide_partnership(_id uuid, _action text, _note text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_station uuid; v_p public.seller_pickup_partnerships%ROWTYPE; v_new text; v_station_side boolean; v_seller_side boolean; v_admin boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT station_id INTO v_station FROM public.seller_pickup_partnerships WHERE id=_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Partnership not found'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=v_station FOR SHARE;
  SELECT * INTO v_p FROM public.seller_pickup_partnerships WHERE id=_id FOR UPDATE;
  v_station_side := public.is_pickup_operator(v_p.station_id, ARRAY['owner','manager']);
  v_seller_side := v_p.seller_id = auth.uid();
  v_admin := public.has_role(auth.uid(),'admin');
  v_new := CASE _action WHEN 'accept' THEN 'active' WHEN 'reject' THEN 'rejected' WHEN 'suspend' THEN 'suspended' WHEN 'resume' THEN 'active' WHEN 'terminate' THEN 'terminated' ELSE NULL END;
  IF v_new IS NULL THEN RAISE EXCEPTION 'Unknown action'; END IF;
  IF NOT (v_station_side OR (v_seller_side AND _action='terminate') OR v_admin) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF _action='accept' AND v_p.status<>'requested' THEN RAISE EXCEPTION 'Only requests can be accepted'; END IF;
  IF _action='reject' AND v_p.status<>'requested' THEN RAISE EXCEPTION 'Only requests can be rejected'; END IF;
  IF _action='suspend' AND v_p.status<>'active' THEN RAISE EXCEPTION 'Only active partnerships can be suspended'; END IF;
  IF _action='resume' AND v_p.status<>'suspended' THEN RAISE EXCEPTION 'Only suspended partnerships can resume'; END IF;
  IF _action IN ('accept','resume') AND NOT public.is_approved_seller(v_p.seller_id) THEN RAISE EXCEPTION 'Seller is not currently approved'; END IF;
  UPDATE public.seller_pickup_partnerships SET status=v_new,decided_by=auth.uid(),decided_at=now(),note=COALESCE(left(_note,500),note) WHERE id=_id;
  RETURN v_new;
END $$;

-- 5. Safe seller-facing discovery
CREATE OR REPLACE FUNCTION public.pickup_discover_stations(_region text DEFAULT NULL)
RETURNS TABLE(station_code text, business_name text, region text, district text, town text, community text, public_address text, ghanapost_gps text, opening_hours jsonb, operating_days text[], collection_services text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_approved_seller(auth.uid()) OR public.has_role(auth.uid(),'admin')) THEN RAISE EXCEPTION 'Approved seller required'; END IF;
  RETURN QUERY SELECT s.station_code,s.business_name,s.region,s.district,s.town,s.community,s.physical_address,s.ghanapost_gps,s.opening_hours,s.operating_days,s.collection_services
    FROM public.pickup_stations s WHERE s.status='approved' AND (_region IS NULL OR s.region=_region) ORDER BY s.region,s.town,s.business_name LIMIT 500;
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['pickup_submit_application(uuid)','pickup_admin_review(uuid,text,text)','pickup_create_member_invite(uuid,text,text)','pickup_accept_invite(text)','pickup_manage_member(uuid,text)','pickup_request_partnership(uuid,text)','pickup_decide_partnership(uuid,text,text)','pickup_discover_stations(text)'] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;
