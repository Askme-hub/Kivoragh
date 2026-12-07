-- Phase 2D: printable station identity and public QR verification.
-- Apply in one transaction. Existing checkout, messaging and payments are unchanged.
-- A QR is an identifier, not an authentication credential or authorization to collect money.

CREATE TABLE public.pickup_station_verification_tokens (
  station_id uuid PRIMARY KEY REFERENCES public.pickup_stations(id) ON DELETE RESTRICT,
  verification_token text NOT NULL UNIQUE
    CHECK (verification_token ~ '^[a-f0-9]{32}$'),
  issued_by uuid NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.pickup_station_verification_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_station_verification_tokens FROM PUBLIC,anon,authenticated,service_role;
-- Do not expose token lists or issuer identities through PostgREST.
GRANT SELECT ON public.pickup_station_verification_tokens TO service_role;

CREATE FUNCTION public.pickup_issue_verification_token(_station_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_token text;
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  -- Station first, as in other pickup mutations; serializes against suspension.
  PERFORM 1 FROM public.pickup_stations WHERE id=_station_id AND status='approved' FOR UPDATE;
  IF NOT FOUND OR NOT public.is_pickup_operator(_station_id,ARRAY['owner']) THEN
    RAISE EXCEPTION 'Approved station owner required';
  END IF;
  SELECT verification_token INTO v_token
    FROM public.pickup_station_verification_tokens WHERE station_id=_station_id;
  IF FOUND THEN RETURN v_token; END IF;
  v_token:=replace(gen_random_uuid()::text,'-','');
  INSERT INTO public.pickup_station_verification_tokens(station_id,verification_token,issued_by)
    VALUES(_station_id,v_token,v_user);
  RETURN v_token;
END $$;

-- The bearer of the public printed QR can check only the explicitly shared business identity.
-- Unknown, malformed and non-approved tokens all return the same non-verified response.
-- A previously issued QR becomes non-verified immediately on suspension, and can verify
-- again after administrator reactivation without reprinting.
CREATE FUNCTION public.pickup_verify_public_station(_token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_result jsonb;
BEGIN
  IF _token IS NULL OR length(_token)<>32 OR _token !~ '^[a-f0-9]{32}$' THEN
    RETURN jsonb_build_object('verified',false);
  END IF;
  SELECT jsonb_build_object(
    'verified',true,
    'station_code',s.station_code,
    'business_name',s.business_name,
    'region',s.region,
    'district',s.district,
    'town',s.town,
    'public_address',s.physical_address,
    'ghanapost_gps',s.ghanapost_gps
  ) INTO v_result
  FROM public.pickup_station_verification_tokens t
  JOIN public.pickup_stations s ON s.id=t.station_id
  WHERE t.verification_token=_token AND s.status='approved';
  RETURN COALESCE(v_result,jsonb_build_object('verified',false));
END $$;

REVOKE EXECUTE ON FUNCTION public.pickup_issue_verification_token(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pickup_issue_verification_token(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.pickup_verify_public_station(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_verify_public_station(text) TO anon,authenticated;
COMMENT ON FUNCTION public.pickup_issue_verification_token(uuid) IS
  'Owner explicitly publishes the approved station business identity and physical address for public QR verification. Stable across reprints.';
COMMENT ON FUNCTION public.pickup_verify_public_station(text) IS
  'Limited public approval lookup. Never cache a positive response for offline verification. Does not authorize payments or parcel collection.';
