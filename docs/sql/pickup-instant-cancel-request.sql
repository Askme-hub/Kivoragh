-- Record owner-authorized cancellation requests without reversing uncertain payments.
-- Safe to install while the pilot is active. Does not modify existing orders or payment gates.
BEGIN;
CREATE TABLE IF NOT EXISTS public.pickup_instant_cancel_requests(
 group_id uuid PRIMARY KEY REFERENCES public.checkout_groups(id) ON DELETE RESTRICT,
 customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.pickup_instant_cancel_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_instant_cancel_requests FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.pickup_instant_cancel_request_status(_group_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.pickup_instant_group_requests r JOIN public.checkout_groups g ON g.id=r.group_id WHERE r.group_id=_group_id AND r.customer_id=auth.uid() AND g.customer_id=auth.uid()) THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
 RETURN jsonb_build_object('requested',EXISTS(SELECT 1 FROM public.pickup_instant_cancel_requests WHERE group_id=_group_id AND customer_id=auth.uid()));
END;
$f$;
CREATE OR REPLACE FUNCTION public.pickup_request_instant_cancel(_group_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_user uuid:=auth.uid();
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
 PERFORM 1 FROM public.checkout_groups g JOIN public.pickup_instant_group_requests r ON r.group_id=g.id AND r.customer_id=g.customer_id WHERE g.id=_group_id AND g.customer_id=v_user FOR UPDATE OF g;
 IF NOT FOUND THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM public.pickup_instant_cancel_requests WHERE group_id=_group_id AND customer_id=v_user) THEN RETURN jsonb_build_object('requested',true); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=_group_id AND customer_id=v_user) THEN RAISE EXCEPTION 'Use unpaid order cancellation'; END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_group_payment_receipts WHERE group_id=_group_id) OR EXISTS(SELECT 1 FROM public.checkout_group_orders c JOIN public.orders o ON o.id=c.order_id WHERE c.group_id=_group_id AND (o.payment_status IS DISTINCT FROM 'pending' OR o.status IS DISTINCT FROM 'pending_payment')) THEN RAISE EXCEPTION 'Payment or order status changed; contact support'; END IF;
 INSERT INTO public.pickup_instant_cancel_requests(group_id,customer_id) VALUES(_group_id,v_user);
 RETURN jsonb_build_object('requested',true);
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_request_instant_cancel(uuid),public.pickup_instant_cancel_request_status(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_request_instant_cancel(uuid),public.pickup_instant_cancel_request_status(uuid) TO authenticated;

-- No fresh OTP or initial attempt after an accepted cancellation request.
-- Do not block completion of an already claimed attempt or status reconciliation.
CREATE OR REPLACE FUNCTION public.pickup_guard_cancel_requested_attempt()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
BEGIN
 IF NEW.stage NOT IN ('initial_in_flight','otp_in_flight') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.stage IS NOT DISTINCT FROM OLD.stage AND NEW.attempt_token IS NOT DISTINCT FROM OLD.attempt_token THEN RETURN NEW; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.pickup_instant_cancel_requests WHERE group_id=NEW.group_id) THEN RAISE EXCEPTION 'Cancellation requested; do not submit payment'; END IF;
 RETURN NEW;
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_guard_cancel_requested_attempt() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS aa_pickup_cancel_requested_attempt ON public.checkout_group_provider_sessions;
CREATE TRIGGER aa_pickup_cancel_requested_attempt BEFORE INSERT OR UPDATE ON public.checkout_group_provider_sessions FOR EACH ROW EXECUTE FUNCTION public.pickup_guard_cancel_requested_attempt();
COMMIT;
SELECT has_function_privilege('authenticated','public.pickup_request_instant_cancel(uuid)','EXECUTE') AS owner_request_enabled,
 NOT has_function_privilege('anon','public.pickup_request_instant_cancel(uuid)','EXECUTE') AS anonymous_blocked,
 NOT has_table_privilege('authenticated','public.pickup_instant_cancel_requests','INSERT') AS direct_insert_blocked,
 EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.checkout_group_provider_sessions'::regclass AND tgname='aa_pickup_cancel_requested_attempt' AND tgenabled IN ('O','A')) AS payment_claim_guard_installed;
-- Operator review queue: no payer numbers or OTPs.
SELECT r.group_id,g.group_number,p.reference,p.amount,p.currency,s.stage,r.requested_at,
 EXISTS(SELECT 1 FROM public.checkout_group_payment_receipts x WHERE x.group_id=r.group_id) AS receipt_recorded
FROM public.pickup_instant_cancel_requests r JOIN public.checkout_groups g ON g.id=r.group_id
JOIN public.checkout_group_payment_requests p ON p.group_id=r.group_id
LEFT JOIN public.checkout_group_provider_sessions s ON s.group_id=r.group_id
ORDER BY r.requested_at DESC;
