-- Manual Lovable SQL migration: mobile authentication API, service-role only.
BEGIN;
CREATE TABLE IF NOT EXISTS public.mobile_auth_rate_buckets (
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL CHECK (hits > 0),
  PRIMARY KEY (bucket, window_start)
);
ALTER TABLE public.mobile_auth_rate_buckets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mobile_auth_rate_buckets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mobile_auth_rate_buckets TO service_role;

CREATE OR REPLACE FUNCTION public.mobile_auth_rate_hit(p_bucket text, p_seconds integer, p_limit integer)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_start timestamptz; v_hits integer;
BEGIN
  IF p_bucket IS NULL OR length(p_bucket)>160 OR p_seconds NOT IN (60,600,3600) OR p_limit NOT BETWEEN 1 AND 500 THEN
    RETURN false;
  END IF;
  v_start:=to_timestamp(floor(extract(epoch FROM clock_timestamp())/p_seconds)*p_seconds);
  INSERT INTO public.mobile_auth_rate_buckets(bucket,window_start,hits) VALUES(p_bucket,v_start,1)
  ON CONFLICT (bucket,window_start) DO UPDATE SET hits=mobile_auth_rate_buckets.hits+1
  WHERE mobile_auth_rate_buckets.hits<p_limit
  RETURNING hits INTO v_hits;
  -- Bounded retention; only touch expired rows opportunistically.
  IF random()<0.02 THEN
    DELETE FROM public.mobile_auth_rate_buckets WHERE (bucket,window_start) IN
      (SELECT bucket,window_start FROM public.mobile_auth_rate_buckets WHERE window_start<now()-interval '2 days' LIMIT 500);
  END IF;
  RETURN v_hits IS NOT NULL;
END; $$;
REVOKE ALL ON FUNCTION public.mobile_auth_rate_hit(text,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mobile_auth_rate_hit(text,integer,integer) TO service_role;

CREATE TABLE IF NOT EXISTS public.mobile_phone_challenges (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  phone text NOT NULL CHECK (phone ~ '^233[235][0-9]{8}$'),
  challenge_id uuid NOT NULL UNIQUE,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5)
);
ALTER TABLE public.mobile_phone_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mobile_phone_challenges FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mobile_phone_challenges TO service_role;

CREATE OR REPLACE FUNCTION public.mobile_verify_phone(p_user uuid,p_phone text,p_challenge uuid,p_hash text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_row public.mobile_phone_challenges%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_phone, 9271));
  SELECT * INTO v_row FROM public.mobile_phone_challenges WHERE user_id=p_user FOR UPDATE;
  IF NOT FOUND OR v_row.challenge_id<>p_challenge OR v_row.phone<>p_phone OR v_row.expires_at<=now() OR v_row.attempts>=5 THEN
    RETURN 'expired';
  END IF;
  IF v_row.code_hash<>p_hash THEN
    UPDATE public.mobile_phone_challenges SET attempts=attempts+1 WHERE user_id=p_user;
    RETURN 'incorrect';
  END IF;
  IF EXISTS(SELECT 1 FROM public.profiles WHERE phone=p_phone AND phone_verified_at IS NOT NULL AND id<>p_user) THEN
    RETURN 'unavailable';
  END IF;
  UPDATE public.profiles SET phone=p_phone,phone_verified_at=now() WHERE id=p_user;
  IF NOT FOUND THEN RETURN 'unavailable'; END IF;
  -- Existing COD proof contract. This completed record cannot be used as a pending OTP.
  INSERT INTO public.phone_verifications(user_id,phone,code_hash,expires_at,verified_at)
  VALUES(p_user,p_phone,p_hash,now(),now());
  DELETE FROM public.mobile_phone_challenges WHERE user_id=p_user;
  RETURN 'ok';
END; $$;
REVOKE ALL ON FUNCTION public.mobile_verify_phone(uuid,text,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mobile_verify_phone(uuid,text,uuid,text) TO service_role;
COMMIT;
