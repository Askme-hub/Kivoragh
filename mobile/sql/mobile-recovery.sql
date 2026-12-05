-- Install before testing the native password recovery endpoints.
BEGIN;
CREATE TABLE IF NOT EXISTS public.mobile_recovery_challenges (
  phone text PRIMARY KEY CHECK (phone ~ '^233[235][0-9]{8}$'),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_verified_at timestamptz NOT NULL,
  challenge_id uuid NOT NULL UNIQUE,
  code_hash text NOT NULL CHECK (length(code_hash) = 64),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  consumed_at timestamptz
);
ALTER TABLE public.mobile_recovery_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mobile_recovery_challenges FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mobile_recovery_challenges TO service_role;

CREATE OR REPLACE FUNCTION public.mobile_claim_recovery(
  p_phone text, p_challenge uuid, p_hash text
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $function$
DECLARE
  v_row public.mobile_recovery_challenges%ROWTYPE;
BEGIN
  IF p_phone IS NULL OR p_phone !~ '^233[235][0-9]{8}$'
    OR p_challenge IS NULL OR p_hash IS NULL THEN RETURN NULL; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_phone, 9271));
  SELECT * INTO v_row FROM public.mobile_recovery_challenges
    WHERE phone = p_phone AND challenge_id = p_challenge FOR UPDATE;
  IF NOT FOUND OR v_row.consumed_at IS NOT NULL OR v_row.attempts >= 5
    OR v_row.expires_at <= pg_catalog.clock_timestamp() THEN RETURN NULL; END IF;
  IF v_row.code_hash <> p_hash THEN
    UPDATE public.mobile_recovery_challenges SET attempts = attempts + 1
      WHERE phone = p_phone AND challenge_id = p_challenge;
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles
    WHERE id = v_row.user_id AND phone = p_phone AND phone_verified_at = v_row.owner_verified_at)
    OR EXISTS (SELECT 1 FROM public.profiles
      WHERE id <> v_row.user_id AND phone = p_phone AND phone_verified_at IS NOT NULL)
    THEN RETURN NULL; END IF;
  UPDATE public.mobile_recovery_challenges SET consumed_at = pg_catalog.clock_timestamp()
    WHERE phone = p_phone AND challenge_id = p_challenge;
  RETURN v_row.user_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.mobile_claim_recovery(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mobile_claim_recovery(text, uuid, text) TO service_role;
COMMIT;
