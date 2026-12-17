-- Rollback-only behavior check against an ordinary cancelled pending website
-- order in a STAGING database. No provider requests. Do NOT use a real paid order.
-- Replace STAGING_ORDER_NUMBER with an existing cancelled unpaid test order.
-- The entire transaction rolls back; all test evidence is fabricated for this test only.
BEGIN;
DO $$
DECLARE o public.orders%ROWTYPE; actor uuid; evidence uuid; closed uuid; amount numeric; rejected boolean:=false;
BEGIN
  IF (SELECT enabled FROM public.mobile_payment_config WHERE id=1) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Disable the mobile pilot before testing'; END IF;
  SELECT * INTO STRICT o FROM public.orders WHERE order_number='STAGING_ORDER_NUMBER';
  SELECT user_id INTO STRICT actor FROM public.user_roles WHERE role='admin' ORDER BY user_id LIMIT 1;
  amount:=o.total-COALESCE(o.store_credit_applied,0);
  IF NOT public.ordinary_cancelled_reviewable(o.id) OR o.payment_status<>'pending'
    OR COALESCE(o.amount_paid,0)>0 OR public.ordinary_payment_support_closed(o.id,o.payment_reference,amount) THEN
    RAISE EXCEPTION 'Choose a cancelled ordinary staging order with pending uncollected payment';
  END IF;
  BEGIN
    PERFORM public.admin_ordinary_payment_event(gen_random_uuid(),o.id,o.payment_reference,amount,'support_evidence','staging-test','This must be rejected');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Forbidden' THEN RAISE; END IF;
    rejected:=true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Non-admin evidence accepted'; END IF;
  evidence:=public.admin_ordinary_payment_event(actor,o.id,o.payment_reference,amount,'support_evidence','staging-test','Synthetic rollback-only test evidence.');
  IF public.ordinary_payment_support_closed(o.id,o.payment_reference,amount) THEN RAISE EXCEPTION 'Evidence alone released closure'; END IF;
  rejected:=false;
  BEGIN
    PERFORM public.owner_close_ordinary_nonpayment(evidence,'not confirmed');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Explicit provider confirmation required' THEN RAISE; END IF;
    rejected:=true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Implicit closure accepted'; END IF;
  closed:=public.owner_close_ordinary_nonpayment(evidence,'PROVIDER CONFIRMED TERMINAL NONCOLLECTION');
  IF closed IS NULL OR NOT public.ordinary_payment_support_closed(o.id,o.payment_reference,amount)
    OR public.ordinary_payment_support_closed(o.id,o.payment_reference,amount+0.01)
    OR (SELECT payment_status FROM public.orders WHERE id=o.id)<>'pending'
    OR (SELECT status FROM public.orders WHERE id=o.id)<>'cancelled'
  THEN RAISE EXCEPTION 'Closure did not preserve original order and exact identity'; END IF;
  IF o.payment_reference ~ ('^KV-'||left(replace(o.id::text,'-',''),12)||'-[0-9]+$') THEN
    -- Observe synthetic verified receipt; do not call actual finalization/provider.
    PERFORM public.admin_ordinary_payment_event(actor,o.id,o.payment_reference,amount,'provider_paid',NULL,'Synthetic rollback-only late receipt observation.');
    IF public.ordinary_payment_support_closed(o.id,o.payment_reference,amount) THEN RAISE EXCEPTION 'Observed receipt failed to override closure'; END IF;
  END IF;
END $$;
ROLLBACK;
SELECT NOT enabled AS pilot_still_disabled FROM public.mobile_payment_config WHERE id=1;
