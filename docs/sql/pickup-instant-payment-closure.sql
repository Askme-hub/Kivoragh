-- Close an initiated instant order only after verified terminal non-payment.
-- Does not enable payment features or cancel any existing order on installation.
BEGIN;
CREATE TABLE IF NOT EXISTS public.pickup_instant_payment_closures(
 group_id uuid PRIMARY KEY REFERENCES public.checkout_groups(id) ON DELETE RESTRICT,
 reference text NOT NULL UNIQUE,
 amount numeric(12,2) NOT NULL CHECK(amount>0),
 source text NOT NULL CHECK(source IN ('provider_terminal_failure','provider_support_confirmation')),
 evidence_reference text NOT NULL CHECK(char_length(trim(evidence_reference)) BETWEEN 3 AND 240),
 closed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.pickup_instant_payment_closures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_instant_payment_closures FROM PUBLIC,anon,authenticated,service_role;

-- Preserve the F8 private authorization and receipt checks, permitting a
-- reserved checkout only when its immutable closure is recorded in this transaction.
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
 IF EXISTS(SELECT 1 FROM public.checkout_group_payment_receipts WHERE group_id=v_group) THEN RAISE EXCEPTION 'Verified payment requires review'; END IF;
 IF (EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group)
 OR EXISTS(SELECT 1 FROM public.checkout_group_provider_sessions WHERE group_id=v_group))
 AND NOT EXISTS(SELECT 1 FROM public.pickup_instant_payment_closures WHERE group_id=v_group)
 THEN RAISE EXCEPTION 'Payment reserved; reconciliation required'; END IF;
 RETURN NEW;
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_guard_instant_unpaid_cancel() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.pickup_close_instant_nonpayment(_reference text,_amount numeric,_source text,_evidence_reference text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_group uuid; v_customer uuid; v_expected integer; v_count integer; v_changed integer; v_total numeric; v_stage text;
BEGIN
 IF _source IS NULL OR _source NOT IN ('provider_terminal_failure','provider_support_confirmation')
 OR _reference IS NULL OR _reference !~ '^KVG-PAY-[a-f0-9]{32}$'
 OR _amount IS NULL OR _amount<=0 OR _amount<>round(_amount,2)
 OR _evidence_reference IS NULL OR char_length(trim(_evidence_reference)) NOT BETWEEN 3 AND 240 THEN RAISE EXCEPTION 'Verified non-payment evidence required'; END IF;
 SELECT p.group_id,p.customer_id INTO v_group,v_customer FROM public.checkout_group_payment_requests p
 JOIN public.pickup_instant_group_requests r ON r.group_id=p.group_id AND r.customer_id=p.customer_id
 WHERE p.reference=_reference AND p.amount=_amount AND p.currency='GHS' AND p.provider='moolre';
 IF NOT FOUND THEN RETURN jsonb_build_object('status','review'); END IF;
 PERFORM 1 FROM public.checkout_groups WHERE id=v_group AND customer_id=v_customer FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_group_payment_receipts WHERE group_id=v_group) THEN RETURN jsonb_build_object('status','review'); END IF;
 IF EXISTS(SELECT 1 FROM public.pickup_instant_payment_closures WHERE group_id=v_group) THEN RETURN jsonb_build_object('status','cancelled','group_id',v_group); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_cancel_requests WHERE group_id=v_group AND customer_id=v_customer) THEN RETURN jsonb_build_object('status','cancellation_required'); END IF;
 SELECT stage INTO v_stage FROM public.checkout_group_provider_sessions WHERE group_id=v_group FOR UPDATE;
 IF NOT FOUND OR v_stage NOT IN ('review','prompt','otp_required') THEN RETURN jsonb_build_object('status','review'); END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_group_payment_reviews WHERE group_id=v_group AND status='pending') THEN RETURN jsonb_build_object('status','review'); END IF;
 SELECT expected_order_count,external_amount_due INTO v_expected,v_total FROM public.checkout_group_financials
 WHERE group_id=v_group AND payment_method='online' AND store_credit_total=0;
 IF v_expected IS NULL OR v_total IS DISTINCT FROM _amount THEN RETURN jsonb_build_object('status','review'); END IF;
 PERFORM 1 FROM public.orders o JOIN public.checkout_group_orders c ON c.order_id=o.id WHERE c.group_id=v_group ORDER BY o.id FOR UPDATE OF o;
 SELECT count(*) INTO v_count FROM public.checkout_group_orders c JOIN public.orders o ON o.id=c.order_id WHERE c.group_id=v_group
 AND o.user_id=v_customer AND o.payment_method='online' AND o.payment_status='pending' AND o.status='pending_payment'
 AND o.payment_reference IS NULL AND o.amount_paid IS NULL AND o.refund_status='none'
 AND NOT EXISTS(SELECT 1 FROM public.pickup_payment_requests p WHERE p.order_id=o.id)
 AND NOT EXISTS(SELECT 1 FROM public.pickup_parcels p WHERE p.order_id=o.id)
 AND NOT EXISTS(SELECT 1 FROM public.order_issues i WHERE i.order_id=o.id AND i.status='open');
 IF v_count<>v_expected OR (SELECT count(*) FROM public.checkout_group_orders WHERE group_id=v_group)<>v_expected
 OR (SELECT count(*) FROM public.checkout_group_payment_allocations WHERE group_id=v_group)<>v_expected
 OR (SELECT sum(allocated_amount) FROM public.checkout_group_payment_allocations WHERE group_id=v_group) IS DISTINCT FROM _amount
 THEN RETURN jsonb_build_object('status','review'); END IF;
 PERFORM 1 FROM public.products p WHERE p.id IN(SELECT i.product_id FROM public.order_items i JOIN public.checkout_group_orders c ON c.order_id=i.order_id WHERE c.group_id=v_group) ORDER BY p.id FOR UPDATE;
 INSERT INTO public.pickup_instant_payment_closures(group_id,reference,amount,source,evidence_reference) VALUES(v_group,_reference,_amount,_source,trim(_evidence_reference));
 INSERT INTO public.pickup_instant_cancel_authorizations(group_id,transaction_id) VALUES(v_group,txid_current());
 UPDATE public.orders o SET status='cancelled',cancelled_at=clock_timestamp(),cancelled_by='buyer'
 FROM public.checkout_group_orders c WHERE c.group_id=v_group AND c.order_id=o.id AND o.status='pending_payment' AND o.payment_status='pending';
 GET DIAGNOSTICS v_changed=ROW_COUNT;
 IF v_changed<>v_expected THEN RAISE EXCEPTION 'Atomic cancellation failed'; END IF;
 DELETE FROM public.pickup_instant_cancel_authorizations WHERE group_id=v_group AND transaction_id=txid_current();
 RETURN jsonb_build_object('status','cancelled','group_id',v_group);
END;
$f$;
-- Private core; support-confirmation calls are database-owner only.
REVOKE ALL ON FUNCTION public.pickup_close_instant_nonpayment(text,numeric,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.pickup_close_verified_failed_payment(_reference text,_amount numeric,_provider_transaction_id text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $f$
 SELECT public.pickup_close_instant_nonpayment(_reference,_amount,'provider_terminal_failure',_provider_transaction_id);
$f$;
REVOKE ALL ON FUNCTION public.pickup_close_verified_failed_payment(text,numeric,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_close_verified_failed_payment(text,numeric,text) TO service_role;

-- Existing reservations remain immutable. A late receipt always overrides the
-- cancelled presentation with review, and is never discarded.
DO $patch$
DECLARE v_def text; v_new text;
BEGIN
 v_def:=pg_get_functiondef('public.my_checkout_group_payment(uuid)'::regprocedure);
 IF position('public.pickup_instant_payment_closures' IN v_def)=0 THEN
  v_new:=regexp_replace(v_def,'WHEN v_cancelled_count > 0 AND v_reserved[[:space:]]+THEN ''review''',
  'WHEN v_cancelled_count = v_count AND v_cancelled_count > 0 AND NOT v_verified AND EXISTS(SELECT 1 FROM public.pickup_instant_payment_closures WHERE group_id=_group_id) THEN ''cancelled'' WHEN v_cancelled_count > 0 AND v_reserved THEN ''review''');
  IF v_new=v_def THEN RAISE EXCEPTION 'Unexpected master payment status contract'; END IF;
  EXECUTE v_new;
 END IF;
 v_def:=pg_get_functiondef('public.pickup_server_prepare_instant_group(uuid,uuid,uuid,jsonb,text,text,numeric)'::regprocedure);
 IF position('public.pickup_instant_payment_closures' IN v_def)=0 THEN
  v_new:=replace(v_def,'AND o.payment_status<>''paid'')','AND o.payment_status<>''paid'' AND NOT EXISTS(SELECT 1 FROM public.pickup_instant_payment_closures z WHERE z.group_id=r.group_id AND o.status=''cancelled''))');
  IF v_new=v_def THEN RAISE EXCEPTION 'Unexpected unresolved checkout guard'; END IF;
  EXECUTE v_new;
 END IF;
 v_def:=pg_get_functiondef('public.finalize_verified_checkout_group(uuid)'::regprocedure);
 IF position('Cancellation requested before fulfillment' IN v_def)=0 THEN
  v_new:=replace(v_def,'-- Verify the number and amount of allocations.',
  'IF EXISTS(SELECT 1 FROM public.pickup_instant_cancel_requests WHERE group_id=_group_id) AND EXISTS(SELECT 1 FROM public.checkout_group_orders c JOIN public.orders o ON o.id=c.order_id WHERE c.group_id=_group_id AND o.payment_status<>''paid'') THEN PERFORM public.record_group_payment_review(_group_id,v_request.reference,v_receipt.provider_transaction_id,v_receipt.verified_amount,''Cancellation requested before fulfillment''); RETURN jsonb_build_object(''success'',false,''status'',''review'',''receipt_recorded'',true); END IF;' || chr(10) || '-- Verify the number and amount of allocations.');
  IF v_new=v_def THEN RAISE EXCEPTION 'Unexpected group finalizer contract'; END IF;
  EXECUTE v_new;
 END IF;
END;
$patch$;
COMMIT;

SELECT
 NOT has_function_privilege('authenticated','public.pickup_close_verified_failed_payment(text,numeric,text)','EXECUTE') AND NOT has_function_privilege('anon','public.pickup_close_verified_failed_payment(text,numeric,text)','EXECUTE') AS customers_cannot_close_reserved_payment,
 has_function_privilege('service_role','public.pickup_close_verified_failed_payment(text,numeric,text)','EXECUTE') AS trusted_failure_close_enabled,
 NOT has_function_privilege('service_role','public.pickup_close_instant_nonpayment(text,numeric,text,text)','EXECUTE') AS support_override_private,
 NOT has_table_privilege('authenticated','public.pickup_instant_payment_closures','INSERT') AND NOT has_table_privilege('service_role','public.pickup_instant_payment_closures','INSERT') AS closure_ledger_private,
 position('Cancellation requested before fulfillment' IN pg_get_functiondef('public.finalize_verified_checkout_group(uuid)'::regprocedure))>0 AS cancelled_payment_fulfillment_blocked,
 position('public.pickup_instant_payment_closures' IN pg_get_functiondef('public.pickup_server_prepare_instant_group(uuid,uuid,uuid,jsonb,text,text,numeric)'::regprocedure))>0 AS resolved_order_no_longer_blocks_checkout;
