-- Phase 6C: private, single-attempt, account-scoped LIVE pilot.
-- Applying this migration leaves all native collections disabled. Run after
-- mobile-payment-attempts.sql, before any pilot activation.
BEGIN;
ALTER TABLE public.mobile_payment_config
  ADD COLUMN IF NOT EXISTS pilot_user_id uuid,
  ADD COLUMN IF NOT EXISTS pilot_max_total numeric(12,2) NOT NULL DEFAULT 20 CHECK(pilot_max_total>0 AND pilot_max_total<=100),
  ADD COLUMN IF NOT EXISTS pilot_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS pilot_expires_at timestamptz;
UPDATE public.mobile_payment_config SET enabled=false,pilot_user_id=NULL,pilot_started_at=NULL,pilot_expires_at=NULL WHERE id=1;
CREATE OR REPLACE FUNCTION public.mobile_payment_claim_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE config public.mobile_payment_config%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,621727));
  SELECT * INTO config FROM public.mobile_payment_config WHERE id=1 FOR SHARE;
  IF NOT FOUND OR config.enabled IS DISTINCT FROM true
    OR config.pilot_user_id IS DISTINCT FROM NEW.user_id
    OR config.pilot_started_at IS NULL OR config.pilot_expires_at IS NULL
    OR config.pilot_started_at>clock_timestamp() OR config.pilot_expires_at<=clock_timestamp()
    OR config.pilot_expires_at-config.pilot_started_at>interval '2 hours'
    OR NEW.amount>config.pilot_max_total THEN
    RAISE EXCEPTION 'Native live pilot unavailable';
  END IF;
  NEW.created_at:=clock_timestamp();
  -- Every claim (including failed/aborted) consumes this pilot window. The
  -- per-customer lock also serializes claims across devices and request keys.
  IF EXISTS(SELECT 1 FROM public.mobile_payment_attempts a
    WHERE a.user_id=NEW.user_id AND a.created_at>=config.pilot_started_at) THEN
    RAISE EXCEPTION 'Native live pilot allowance already used';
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

REVOKE ALL ON FUNCTION public.mobile_payment_claim_guard() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;

-- Read-only checks. All should be true.
SELECT
  (SELECT NOT enabled AND pilot_user_id IS NULL AND pilot_started_at IS NULL AND pilot_expires_at IS NULL FROM public.mobile_payment_config WHERE id=1) AS pilot_disabled,
  (SELECT pilot_max_total>0 AND pilot_max_total<=100 FROM public.mobile_payment_config WHERE id=1) AS cap_bounded,
  NOT has_table_privilege('authenticated','public.mobile_payment_config','SELECT')
    AND NOT has_table_privilege('authenticated','public.mobile_payment_config','UPDATE')
    AND NOT has_table_privilege('anon','public.mobile_payment_config','SELECT') AS customer_config_blocked,
  has_table_privilege('service_role','public.mobile_payment_config','SELECT')
    AND NOT has_table_privilege('service_role','public.mobile_payment_config','UPDATE') AS readonly_server_config,
  EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.mobile_payment_attempts'::regclass AND tgname='mobile_payment_claim_guard' AND tgenabled='O') AS claim_guard_active;

-- Do NOT enable the pilot yet. Review the server release checklist first.
-- Kill switch (does not clear the ledger or stop status reconciliation):
-- UPDATE public.mobile_payment_config SET enabled=false WHERE id=1;
