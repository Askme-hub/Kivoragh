-- F8: cancel only an entirely unpaid instant checkout before any payment reservation.
-- Existing stock restoration triggers remain the sole inventory writer.
BEGIN;
DO $guard$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled AND NOT order_bridge_enabled AND NOT payment_connection_enabled) THEN RAISE EXCEPTION 'Keep instant checkout disabled'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgfoid='public.restore_stock_on_order_cancel()'::regprocedure AND tgenabled IN ('O','A')) THEN RAISE EXCEPTION 'Stock restoration trigger unavailable'; END IF;
END;
$guard$;
CREATE TABLE IF NOT EXISTS public.pickup_instant_cancel_authorizations(
 group_id uuid PRIMARY KEY REFERENCES public.checkout_groups(id) ON DELETE RESTRICT,
 transaction_id bigint NOT NULL
);
ALTER TABLE public.pickup_instant_cancel_authorizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_instant_cancel_authorizations FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.pickup_guard_instant_unpaid_cancel()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_group uuid;
BEGIN
 IF OLD.payment_status IS DISTINCT FROM 'pending' OR OLD.status='cancelled' THEN RETURN NEW; END IF;
 IF NEW.status IS DISTINCT FROM 'cancelled' AND NEW.payment_status NOT IN ('failed','cancelled') THEN RETURN NEW; END IF;
 SELECT c.group_id INTO v_group FROM public.checkout_group_orders c JOIN public.pickup_instant_group_requests r ON r.group_id=c.group_id WHERE c.order_id=OLD.id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF NEW.status IS DISTINCT FROM 'cancelled' OR NEW.payment_status IS DISTINCT FROM OLD.payment_status
 OR NOT EXISTS(SELECT 1 FROM public.pickup_instant_cancel_authorizations a WHERE a.group_id=v_group AND a.transaction_id=txid_current())
 THEN RAISE EXCEPTION 'Cancel unpaid instant orders through their master checkout'; END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group)
 OR EXISTS(SELECT 1 FROM public.checkout_group_provider_sessions WHERE group_id=v_group)
 OR EXISTS(SELECT 1 FROM public.checkout_group_payment_receipts WHERE group_id=v_group)
 THEN RAISE EXCEPTION 'Payment reserved; reconciliation required'; END IF;
 RETURN NEW;
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_guard_instant_unpaid_cancel() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS aa_guard_instant_unpaid_cancel ON public.orders;
CREATE TRIGGER aa_guard_instant_unpaid_cancel BEFORE UPDATE OF status,payment_status ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.pickup_guard_instant_unpaid_cancel();

CREATE OR REPLACE FUNCTION public.pickup_cancel_unpaid_instant_group(_group_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_user uuid:=auth.uid(); v_expected integer; v_count integer; v_cancelled integer; v_changed integer;
BEGIN
 IF v_user IS NULL OR _group_id IS NULL THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
 -- Same master lock as payment initiation. No lock-order inversion on child rows.
 PERFORM 1 FROM public.checkout_groups g JOIN public.pickup_instant_group_requests r ON r.group_id=g.id AND r.customer_id=g.customer_id
 WHERE g.id=_group_id AND g.customer_id=v_user FOR UPDATE OF g;
 IF NOT FOUND THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=_group_id)
 OR EXISTS(SELECT 1 FROM public.checkout_group_provider_sessions WHERE group_id=_group_id)
 OR EXISTS(SELECT 1 FROM public.checkout_group_payment_receipts WHERE group_id=_group_id)
 OR EXISTS(SELECT 1 FROM public.checkout_group_payment_allocations WHERE group_id=_group_id)
 OR EXISTS(SELECT 1 FROM public.checkout_group_payment_reviews WHERE group_id=_group_id)
 THEN RAISE EXCEPTION 'Payment reserved; reconciliation required'; END IF;
 SELECT expected_order_count INTO v_expected FROM public.checkout_group_financials WHERE group_id=_group_id AND payment_method='online' AND store_credit_total=0;
 IF v_expected IS NULL THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
 PERFORM 1 FROM public.orders o JOIN public.checkout_group_orders c ON c.order_id=o.id WHERE c.group_id=_group_id ORDER BY o.id FOR UPDATE OF o;
 SELECT count(*),count(*) FILTER(WHERE o.status='cancelled') INTO v_count,v_cancelled
 FROM public.checkout_group_orders c JOIN public.orders o ON o.id=c.order_id
 WHERE c.group_id=_group_id AND o.user_id=v_user AND o.payment_method='online' AND o.payment_status='pending'
 AND o.payment_reference IS NULL AND o.amount_paid IS NULL AND o.refund_status='none';
 IF v_count<>v_expected THEN RAISE EXCEPTION 'Checkout requires review'; END IF;
 IF v_cancelled=v_expected THEN RETURN jsonb_build_object('status','already_cancelled','group_id',_group_id); END IF;
 IF v_cancelled<>0 OR EXISTS(SELECT 1 FROM public.checkout_group_orders c JOIN public.orders o ON o.id=c.order_id
 WHERE c.group_id=_group_id AND (o.status IS DISTINCT FROM 'pending_payment' OR EXISTS(SELECT 1 FROM public.pickup_payment_requests p WHERE p.order_id=o.id)
 OR EXISTS(SELECT 1 FROM public.pickup_parcels p WHERE p.order_id=o.id)
 OR EXISTS(SELECT 1 FROM public.order_issues i WHERE i.order_id=o.id AND i.status='open'))) THEN RAISE EXCEPTION 'Checkout requires review'; END IF;
 -- Lock inventory in deterministic order before existing cancellation triggers restore it.
 PERFORM 1 FROM public.products p WHERE p.id IN(SELECT i.product_id FROM public.order_items i JOIN public.checkout_group_orders c ON c.order_id=i.order_id WHERE c.group_id=_group_id) ORDER BY p.id FOR UPDATE;
 INSERT INTO public.pickup_instant_cancel_authorizations(group_id,transaction_id) VALUES(_group_id,txid_current());
 UPDATE public.orders o SET status='cancelled',cancelled_at=clock_timestamp(),cancelled_by='buyer'
 FROM public.checkout_group_orders c WHERE c.group_id=_group_id AND c.order_id=o.id AND o.status='pending_payment' AND o.payment_status='pending';
 GET DIAGNOSTICS v_changed=ROW_COUNT;
 IF v_changed<>v_expected THEN RAISE EXCEPTION 'Atomic cancellation failed'; END IF;
 DELETE FROM public.pickup_instant_cancel_authorizations WHERE group_id=_group_id AND transaction_id=txid_current();
 RETURN jsonb_build_object('status','cancelled','group_id',_group_id);
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_cancel_unpaid_instant_group(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_cancel_unpaid_instant_group(uuid) TO authenticated;
COMMIT;
SELECT NOT enabled AS instant_checkout_disabled,NOT order_bridge_enabled AS order_bridge_disabled,NOT payment_connection_enabled AS payment_connection_disabled,
 EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgname='aa_guard_instant_unpaid_cancel' AND tgenabled IN ('O','A')) AS atomic_cancel_guard_installed,
 has_function_privilege('authenticated','public.pickup_cancel_unpaid_instant_group(uuid)','EXECUTE') AND NOT has_function_privilege('anon','public.pickup_cancel_unpaid_instant_group(uuid)','EXECUTE') AS owner_cancel_rpc_installed,
 NOT has_table_privilege('authenticated','public.pickup_instant_cancel_authorizations','INSERT') AND NOT has_table_privilege('service_role','public.pickup_instant_cancel_authorizations','INSERT') AS private_authorization_blocked
FROM public.pickup_instant_policy WHERE id=true;
