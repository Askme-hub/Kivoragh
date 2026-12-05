-- Apply manually in Lovable Cloud before enabling OTP-first registration.
BEGIN;
CREATE TABLE IF NOT EXISTS public.phone_signup_challenges (
  phone text PRIMARY KEY CHECK (phone ~ '^233[235][0-9]{8}$'),
  challenge_id uuid NOT NULL UNIQUE,
  code_hash text NOT NULL CHECK (length(code_hash) = 64),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  consumed_at timestamptz
);
ALTER TABLE public.phone_signup_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.phone_signup_challenges FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.phone_signup_challenges TO service_role;
COMMIT;
