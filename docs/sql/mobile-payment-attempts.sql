-- Phase 6B: additive mobile-only payment ledger. Does NOT enable payments.
-- Run once in the Kivora Cloud SQL editor, preferably in staging first.
BEGIN;
CREATE TABLE IF NOT EXISTS public.mobile_payment_config (
  id smallint PRIMARY KEY CHECK (id=1),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO public.mobile_payment_config(id,enabled) VALUES(1,false) ON CONFLICT(id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.mobile_payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL, -- retained with financial records, without blocking account deletion
  request_key uuid NOT NULL,
  state text NOT NULL DEFAULT 'preparing'
    CHECK (state IN ('preparing','collecting','otp','otp_submitting','prompt','review','paid','failed','aborted')),
  amount numeric(12,2) NOT NULL CHECK (amount>0 AND amount<=1000000000),
  channel text NOT NULL CHECK (channel IN ('MTN','TELECEL','AT')),
  payer text NOT NULL CHECK (payer ~ '^233[235][0-9]{8}$'),
  otp_attempts integer NOT NULL DEFAULT 0 CHECK (otp_attempts BETWEEN 0 AND 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz CHECK (acknowledged_at IS NULL OR state IN ('paid','failed','aborted')),
  UNIQUE(user_id,request_key)
);
-- An ambiguous request must be recovered, never replaced. Applies across all native devices.
CREATE UNIQUE INDEX IF NOT EXISTS mobile_payment_one_open_attempt
 ON public.mobile_payment_attempts(user_id)
 WHERE state NOT IN ('paid','failed','aborted');
CREATE UNIQUE INDEX IF NOT EXISTS mobile_payment_one_unacknowledged_attempt
 ON public.mobile_payment_attempts(user_id) WHERE acknowledged_at IS NULL;
ALTER TABLE public.mobile_payment_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_payment_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mobile_payment_config,public.mobile_payment_attempts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.mobile_payment_config TO service_role;
GRANT SELECT,INSERT,UPDATE ON public.mobile_payment_attempts TO service_role;
-- Serialize a mobile claim and an ordinary website order insert for the same
-- customer. Existing web orders are unaffected when there is no mobile attempt.
-- The same transaction lock in both triggers closes the cross-channel race.
CREATE OR REPLACE FUNCTION public.mobile_payment_claim_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,621727));
  IF NOT EXISTS(SELECT 1 FROM public.mobile_payment_config WHERE id=1 AND enabled) THEN
    RAISE EXCEPTION 'Native payments are not enabled';
  END IF;
  IF EXISTS(SELECT 1 FROM public.mobile_payment_attempts a WHERE a.user_id=NEW.user_id AND a.acknowledged_at IS NULL) THEN
    RAISE EXCEPTION 'Acknowledge the original mobile payment before starting another';
  END IF;
  IF EXISTS(SELECT 1 FROM public.orders o WHERE o.user_id=NEW.user_id AND o.payment_status='pending'
    AND (o.status='pending_payment' OR o.payment_reference IS NOT NULL)) THEN
    RAISE EXCEPTION 'Resolve the previous payment before starting another';
  END IF;
  RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION public.mobile_payment_order_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.status='pending_payment' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,621727));
    IF EXISTS(SELECT 1 FROM public.mobile_payment_attempts a WHERE a.user_id=NEW.user_id
      AND a.state NOT IN ('paid','failed','aborted') AND a.id IS DISTINCT FROM NEW.id) THEN
      RAISE EXCEPTION 'Resolve the existing mobile payment before starting another';
    END IF;
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.mobile_payment_claim_guard(),public.mobile_payment_order_guard() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS mobile_payment_claim_guard ON public.mobile_payment_attempts;
CREATE TRIGGER mobile_payment_claim_guard BEFORE INSERT ON public.mobile_payment_attempts FOR EACH ROW EXECUTE FUNCTION public.mobile_payment_claim_guard();
DROP TRIGGER IF EXISTS mobile_payment_order_guard ON public.orders;
CREATE TRIGGER mobile_payment_order_guard BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.mobile_payment_order_guard();

COMMIT;

-- Expected: all true. No payment, order, OTP, or customer data modification.
SELECT
 NOT (SELECT enabled FROM public.mobile_payment_config WHERE id=1) AS payments_disabled,
 (SELECT relrowsecurity FROM pg_class WHERE oid='public.mobile_payment_attempts'::regclass) AS rls_enabled,
 NOT has_table_privilege('anon','public.mobile_payment_attempts','SELECT') AS anonymous_blocked,
 NOT has_table_privilege('authenticated','public.mobile_payment_attempts','SELECT')
 AND NOT has_table_privilege('authenticated','public.mobile_payment_attempts','INSERT')
 AND NOT has_table_privilege('authenticated','public.mobile_payment_attempts','UPDATE') AS customers_blocked,
 has_table_privilege('service_role','public.mobile_payment_attempts','SELECT') AND has_table_privilege('service_role','public.mobile_payment_attempts','INSERT') AND has_table_privilege('service_role','public.mobile_payment_attempts','UPDATE') AS trusted_service_enabled,
 EXISTS(SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='mobile_payment_one_open_attempt') AND EXISTS(SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='mobile_payment_one_unacknowledged_attempt') AS duplicate_guard_available,
 EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgname='mobile_payment_order_guard' AND tgenabled='O')
 AND EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.mobile_payment_attempts'::regclass AND tgname='mobile_payment_claim_guard' AND tgenabled='O') AS cross_channel_guards_available;
-- Do not enable until the migration, server route and staging review are confirmed.
