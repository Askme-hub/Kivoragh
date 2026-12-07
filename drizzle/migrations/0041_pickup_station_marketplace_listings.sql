-- Phase 2A: seller-facing station directory and versioned advertised handling prices.
-- No checkout, money movement, or partnership activation changes in this migration.

ALTER TABLE public.pickup_settings
  ADD COLUMN marketplace_max_fee numeric(10,2) NOT NULL DEFAULT 1000
  CHECK (marketplace_max_fee BETWEEN 0 AND 1000);

CREATE TABLE public.pickup_station_listing_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id uuid NOT NULL REFERENCES public.pickup_stations(id) ON DELETE RESTRICT,
  version_number integer NOT NULL CHECK (version_number > 0),
  suspension_count bigint NOT NULL CHECK (suspension_count >= 0),
  accepting_partnerships boolean NOT NULL DEFAULT false,
  public_phone text NOT NULL CHECK (public_phone ~ '^0[0-9]{9}$'),
  public_description text NOT NULL DEFAULT '' CHECK (char_length(public_description) <= 500),
  share_map_pin boolean NOT NULL DEFAULT false,
  small_parcel_fee numeric(10,2) NOT NULL CHECK (small_parcel_fee BETWEEN 0 AND 1000),
  medium_parcel_fee numeric(10,2) NOT NULL CHECK (medium_parcel_fee BETWEEN 0 AND 1000),
  large_parcel_fee numeric(10,2) NOT NULL CHECK (large_parcel_fee BETWEEN 0 AND 1000),
  cod_extra_fee numeric(10,2) CHECK (cod_extra_fee BETWEEN 0 AND 1000),
  return_fee numeric(10,2) CHECK (return_fee BETWEEN 0 AND 1000),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (station_id, version_number)
);
COMMENT ON TABLE public.pickup_station_listing_versions IS
  'Append-only advertised handling fees in GHS. Not a mutually accepted partnership agreement or checkout authorization. NULL optional fee means service not offered.';
ALTER TABLE public.pickup_station_listing_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_station_listing_versions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.pickup_station_listing_versions TO authenticated;
GRANT SELECT, INSERT ON public.pickup_station_listing_versions TO service_role;
CREATE POLICY "listing history owner and admin read" ON public.pickup_station_listing_versions
  FOR SELECT TO authenticated
  USING (public.is_pickup_member(station_id, ARRAY['owner']) OR public.has_role(auth.uid(),'admin'));

CREATE FUNCTION public.pickup_listing_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  RAISE EXCEPTION 'Advertised price versions are immutable';
END $$;
CREATE TRIGGER pickup_listing_no_update_delete BEFORE UPDATE OR DELETE
  ON public.pickup_station_listing_versions FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_listing_no_truncate BEFORE TRUNCATE
  ON public.pickup_station_listing_versions FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();

CREATE FUNCTION public.pickup_set_marketplace_fee_limit(_max_fee numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Administrator required';
  END IF;
  IF _max_fee IS NULL OR _max_fee < 0 OR _max_fee > 1000 OR _max_fee <> round(_max_fee,2) THEN
    RAISE EXCEPTION 'Invalid maximum fee';
  END IF;
  UPDATE public.pickup_settings SET marketplace_max_fee=_max_fee,
    updated_by=auth.uid(),updated_at=now() WHERE id=true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pickup settings unavailable'; END IF;
END $$;

CREATE FUNCTION public.pickup_publish_listing(
  _station_id uuid,
  _public_phone text,
  _small_fee numeric,
  _medium_fee numeric,
  _large_fee numeric,
  _cod_extra_fee numeric DEFAULT NULL,
  _return_fee numeric DEFAULT NULL,
  _description text DEFAULT '',
  _share_map_pin boolean DEFAULT false
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_station public.pickup_stations%ROWTYPE;
  v_max numeric;
  v_version integer;
  v_suspensions bigint;
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  -- Exclusive station lock serializes publishing with membership changes and suspension.
  SELECT * INTO v_station FROM public.pickup_stations WHERE id=_station_id FOR UPDATE;
  IF NOT FOUND OR v_station.status <> 'approved'
     OR NOT public.is_pickup_operator(_station_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'Approved station owner required';
  END IF;
  IF _public_phone IS NULL OR _public_phone !~ '^0[0-9]{9}$' THEN
    RAISE EXCEPTION 'Enter a public business phone number';
  END IF;
  IF _description IS NULL OR char_length(_description)>500 OR _share_map_pin IS NULL THEN
    RAISE EXCEPTION 'Invalid public profile';
  END IF;
  IF _share_map_pin AND (v_station.latitude IS NULL OR v_station.longitude IS NULL) THEN
    RAISE EXCEPTION 'Station coordinates are required to share the map pin';
  END IF;
  IF NOT ('parcel_collection'=ANY(v_station.collection_services)) THEN
    RAISE EXCEPTION 'Parcel collection service must be available';
  END IF;
  IF _cod_extra_fee IS NOT NULL AND NOT ('cod_collection'=ANY(v_station.collection_services)) THEN
    RAISE EXCEPTION 'COD service is not registered for this station';
  END IF;
  IF _return_fee IS NOT NULL AND NOT ('returns_dropoff'=ANY(v_station.collection_services)) THEN
    RAISE EXCEPTION 'Return dropoff is not registered for this station';
  END IF;
  SELECT marketplace_max_fee INTO v_max FROM public.pickup_settings WHERE id=true FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pickup settings unavailable'; END IF;
  IF _small_fee IS NULL OR _medium_fee IS NULL OR _large_fee IS NULL OR EXISTS (
    SELECT 1 FROM unnest(ARRAY[_small_fee,_medium_fee,_large_fee,_cod_extra_fee,_return_fee]) AS f(amount)
    WHERE amount IS NOT NULL AND (amount < 0 OR amount > v_max OR amount <> round(amount,2))
  ) THEN RAISE EXCEPTION 'Fees must be valid GHS amounts within the administrator limit'; END IF;
  SELECT COALESCE(max(version_number),0)+1 INTO v_version
    FROM public.pickup_station_listing_versions WHERE station_id=_station_id;
  SELECT count(*) INTO v_suspensions FROM public.pickup_station_admin_log WHERE station_id=_station_id AND action='suspend';
  INSERT INTO public.pickup_station_listing_versions(
    station_id,version_number,suspension_count,accepting_partnerships,public_phone,public_description,share_map_pin,
    small_parcel_fee,medium_parcel_fee,large_parcel_fee,cod_extra_fee,return_fee,created_by
  ) VALUES (
    _station_id,v_version,v_suspensions,true,_public_phone,trim(_description),_share_map_pin,
    _small_fee,_medium_fee,_large_fee,_cod_extra_fee,_return_fee,auth.uid()
  ) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION public.pickup_pause_listing(_station_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_old public.pickup_station_listing_versions%ROWTYPE; v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=_station_id AND status='approved' FOR UPDATE;
  IF NOT FOUND OR NOT public.is_pickup_operator(_station_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'Approved station owner required';
  END IF;
  SELECT * INTO v_old FROM public.pickup_station_listing_versions
    WHERE station_id=_station_id ORDER BY version_number DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'No published listing'; END IF;
  IF NOT v_old.accepting_partnerships THEN RETURN v_old.id; END IF;
  INSERT INTO public.pickup_station_listing_versions(
    station_id,version_number,suspension_count,accepting_partnerships,public_phone,public_description,share_map_pin,
    small_parcel_fee,medium_parcel_fee,large_parcel_fee,cod_extra_fee,return_fee,created_by
  ) VALUES (
    _station_id,v_old.version_number+1,v_old.suspension_count,false,v_old.public_phone,v_old.public_description,v_old.share_map_pin,
    v_old.small_parcel_fee,v_old.medium_parcel_fee,v_old.large_parcel_fee,v_old.cod_extra_fee,v_old.return_fee,auth.uid()
  ) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION public.pickup_marketplace_list(
  _region text DEFAULT NULL,
  _query text DEFAULT NULL,
  _limit integer DEFAULT 30,
  _offset integer DEFAULT 0
) RETURNS TABLE(
  station_id uuid,listing_id uuid,version_number integer,station_code text,business_name text,
  region text,district text,town text,community text,public_address text,ghanapost_gps text,
  public_phone text,public_description text,latitude numeric,longitude numeric,
  opening_hours jsonb,operating_days text[],collection_services text[],max_parcel_capacity integer,
  small_parcel_fee numeric,medium_parcel_fee numeric,large_parcel_fee numeric,
  cod_extra_fee numeric,return_fee numeric,approved_at timestamptz
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_approved_seller(auth.uid()) OR public.has_role(auth.uid(),'admin')) THEN
    RAISE EXCEPTION 'Approved seller required';
  END IF;
  IF _limit IS NULL OR _limit NOT BETWEEN 1 AND 100 OR _offset IS NULL OR _offset NOT BETWEEN 0 AND 10000
     OR char_length(COALESCE(_query,''))>120 OR char_length(COALESCE(_region,''))>60 THEN
    RAISE EXCEPTION 'Invalid search parameters';
  END IF;
  RETURN QUERY SELECT s.id,v.id,v.version_number,s.station_code,s.business_name,
    s.region,s.district,s.town,s.community,s.physical_address,s.ghanapost_gps,
    v.public_phone,v.public_description,
    CASE WHEN v.share_map_pin THEN s.latitude ELSE NULL END,
    CASE WHEN v.share_map_pin THEN s.longitude ELSE NULL END,
    s.opening_hours,s.operating_days,
    array_remove(array_remove(s.collection_services,
      CASE WHEN v.cod_extra_fee IS NULL THEN 'cod_collection' ELSE NULL END),
      CASE WHEN v.return_fee IS NULL THEN 'returns_dropoff' ELSE NULL END),
    s.max_parcel_capacity,
    v.small_parcel_fee,v.medium_parcel_fee,v.large_parcel_fee,
    v.cod_extra_fee,v.return_fee,s.approved_at
  FROM public.pickup_stations s
  CROSS JOIN LATERAL (
    SELECT l.* FROM public.pickup_station_listing_versions l
    WHERE l.station_id=s.id ORDER BY l.version_number DESC LIMIT 1
  ) v
  JOIN public.pickup_settings cfg ON cfg.id=true
  WHERE s.status='approved' AND v.accepting_partnerships
    AND greatest(v.small_parcel_fee,v.medium_parcel_fee,v.large_parcel_fee,v.cod_extra_fee,v.return_fee) <= cfg.marketplace_max_fee
    -- A suspended station must explicitly republish after reactivation.
    AND v.suspension_count = (SELECT count(*) FROM public.pickup_station_admin_log a
      WHERE a.station_id=s.id AND a.action='suspend')
    AND (_region IS NULL OR lower(s.region)=lower(trim(_region)))
    AND (COALESCE(trim(_query),'')='' OR strpos(lower(concat_ws(' ',s.station_code,s.business_name,s.region,s.district,s.town,s.community)),lower(trim(_query)))>0)
  ORDER BY lower(s.region),lower(s.town),s.id LIMIT _limit OFFSET _offset;
END $$;

REVOKE EXECUTE ON FUNCTION public.pickup_listing_immutable() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pickup_set_marketplace_fee_limit(numeric) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pickup_publish_listing(uuid,text,numeric,numeric,numeric,numeric,numeric,text,boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pickup_pause_listing(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pickup_marketplace_list(text,text,integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pickup_set_marketplace_fee_limit(numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_publish_listing(uuid,text,numeric,numeric,numeric,numeric,numeric,text,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_pause_listing(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_marketplace_list(text,text,integer,integer) TO authenticated;
