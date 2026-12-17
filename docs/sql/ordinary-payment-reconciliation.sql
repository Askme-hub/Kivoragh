-- Admin reconciliation for ordinary cancelled website orders only.
-- Requires the Phase 6C pilot schema. No live activation or automatic closure.
BEGIN;
UPDATE public.mobile_payment_config SET enabled=false WHERE id=1;

CREATE TABLE IF NOT EXISTS public.ordinary_payment_review_events(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  reference text NOT NULL CHECK(length(reference) BETWEEN 1 AND 200),
  amount numeric(12,2) NOT NULL CHECK(amount>0),
  kind text NOT NULL CHECK(kind IN ('provider_failed','provider_paid','provider_unresolved','support_evidence','provider_support_closed')),
  actor_id uuid NOT NULL,
  evidence_reference text CHECK(evidence_reference IS NULL OR length(trim(evidence_reference)) BETWEEN 3 AND 240),
  note text NOT NULL CHECK(length(trim(note)) BETWEEN 3 AND 1000),
  evidence_id uuid REFERENCES public.ordinary_payment_review_events(id),
  database_actor text NOT NULL DEFAULT session_user,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS ordinary_payment_review_events_order_idx ON public.ordinary_payment_review_events(order_id,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ordinary_payment_one_support_closure ON public.ordinary_payment_review_events(order_id,reference,amount)
  WHERE kind='provider_support_closed';
ALTER TABLE public.ordinary_payment_review_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ordinary_payment_review_events FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.ordinary_payment_review_events TO service_role;

-- Exclude grouped, partner-pickup, native and subscription payment flows.
CREATE OR REPLACE FUNCTION public.ordinary_cancelled_reviewable(_order_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.orders o WHERE o.id=_order_id AND o.status='cancelled' AND o.payment_method='online'
      AND o.payment_reference IS NOT NULL AND length(o.payment_reference) BETWEEN 1 AND 200
      AND o.payment_reference !~* '^(KVG-|KV-MOB-|SUB-)'
      AND o.total-COALESCE(o.store_credit_applied,0)>0
      AND NOT EXISTS(SELECT 1 FROM public.orders other WHERE other.payment_reference=o.payment_reference AND other.id<>o.id)
      AND NOT EXISTS(SELECT 1 FROM public.checkout_group_orders g WHERE g.order_id=o.id)
      AND NOT EXISTS(SELECT 1 FROM public.checkout_group_order_reservations g WHERE g.order_id=o.id)
      AND NOT EXISTS(SELECT 1 FROM public.checkout_group_payment_allocations g WHERE g.order_id=o.id)
      AND NOT EXISTS(SELECT 1 FROM public.pickup_payment_requests p WHERE p.order_id=o.id)
      AND NOT EXISTS(SELECT 1 FROM public.mobile_payment_attempts m WHERE m.id=o.id)
  );
$$;

CREATE OR REPLACE FUNCTION public.ordinary_payment_support_closed(_order_id uuid,_reference text,_amount numeric)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT public.ordinary_cancelled_reviewable(_order_id)
    AND EXISTS(SELECT 1 FROM public.orders o WHERE o.id=_order_id AND COALESCE(o.amount_paid,0)=0)
    AND EXISTS(SELECT 1 FROM public.ordinary_payment_review_events e
      WHERE e.order_id=_order_id AND e.reference=_reference AND e.amount=_amount AND e.kind='provider_support_closed')
    AND NOT EXISTS(SELECT 1 FROM public.ordinary_payment_review_events e
      WHERE e.order_id=_order_id AND e.reference=_reference AND e.amount=_amount AND e.kind='provider_paid');
$$;

CREATE OR REPLACE FUNCTION public.ordinary_payment_blocks_mobile(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS(SELECT 1 FROM public.orders o WHERE o.user_id=_user_id AND o.payment_status='pending'
    AND (o.status='pending_payment' OR o.payment_reference IS NOT NULL)
    AND NOT (o.status='cancelled' AND COALESCE(public.ordinary_payment_support_closed(o.id,o.payment_reference,o.total-COALESCE(o.store_credit_applied,0)),false)));
$$;

-- Only server-verified admin calls can append evidence or provider outcomes.
-- The server's status-check action is the sole caller of provider outcome events;
-- the browser cannot supply outcome, amount, or reference to that action.
CREATE OR REPLACE FUNCTION public.admin_ordinary_payment_event(
  _actor uuid,_order_id uuid,_reference text,_amount numeric,_kind text,_evidence_reference text,_note text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE o public.orders%ROWTYPE; v_id uuid;
BEGIN
  IF NOT COALESCE(public.has_role(_actor,'admin'),false) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF _kind IS NULL OR _kind NOT IN ('provider_failed','provider_paid','provider_unresolved','support_evidence') THEN RAISE EXCEPTION 'Invalid review event'; END IF;
  SELECT * INTO STRICT o FROM public.orders WHERE id=_order_id FOR UPDATE;
  IF NOT public.ordinary_cancelled_reviewable(o.id) OR o.payment_status NOT IN ('pending','failed','paid')
    OR o.payment_reference IS DISTINCT FROM _reference OR (o.total-COALESCE(o.store_credit_applied,0)) IS DISTINCT FROM _amount THEN
    RAISE EXCEPTION 'Order changed or requires a different reconciliation workflow';
  END IF;
  IF _kind LIKE 'provider_%' AND _reference !~ ('^KV-'||left(replace(o.id::text,'-',''),12)||'-[0-9]+$') THEN
    RAISE EXCEPTION 'Payment provider reference requires manual review';
  END IF;
  IF _kind='support_evidence' AND (_evidence_reference IS NULL OR length(trim(_evidence_reference)) NOT BETWEEN 3 AND 240) THEN RAISE EXCEPTION 'Provider evidence reference required'; END IF;
  IF _kind='provider_failed' AND (o.payment_status='paid' OR COALESCE(o.amount_paid,0)>0 OR EXISTS(SELECT 1 FROM public.ordinary_payment_review_events p WHERE p.order_id=o.id AND p.reference=_reference AND p.amount=_amount AND p.kind='provider_paid')) THEN RAISE EXCEPTION 'Payment was previously observed; review required'; END IF;
  IF _kind='provider_failed' AND o.payment_status='pending' THEN
    UPDATE public.orders SET payment_status='failed' WHERE id=o.id AND payment_status='pending' AND status='cancelled';
  END IF;
  INSERT INTO public.ordinary_payment_review_events(order_id,reference,amount,kind,actor_id,evidence_reference,note)
    VALUES(o.id,_reference,_amount,_kind,_actor,nullif(trim(_evidence_reference),''),trim(_note))
    RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Owner-only closure: a support case must expressly establish terminal noncollection
-- for this exact reference and amount. A customer statement or missing provider
-- record alone is insufficient. Leave payment_status pending for late receipt review.
CREATE OR REPLACE FUNCTION public.owner_close_ordinary_nonpayment(_evidence_id uuid,_confirmation text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE e public.ordinary_payment_review_events%ROWTYPE; o public.orders%ROWTYPE; v_id uuid;
BEGIN
  IF _confirmation IS DISTINCT FROM 'PROVIDER CONFIRMED TERMINAL NONCOLLECTION' THEN RAISE EXCEPTION 'Explicit provider confirmation required'; END IF;
  SELECT * INTO STRICT e FROM public.ordinary_payment_review_events WHERE id=_evidence_id AND kind='support_evidence';
  SELECT * INTO STRICT o FROM public.orders WHERE id=e.order_id FOR UPDATE;
  IF NOT COALESCE(public.has_role(e.actor_id,'admin'),false) OR NOT public.ordinary_cancelled_reviewable(o.id) OR o.payment_status<>'pending'
    OR o.payment_reference IS DISTINCT FROM e.reference OR (o.total-COALESCE(o.store_credit_applied,0)) IS DISTINCT FROM e.amount
    OR COALESCE(o.amount_paid,0)>0
    OR EXISTS(SELECT 1 FROM public.ordinary_payment_review_events p WHERE p.order_id=o.id AND p.reference=e.reference AND p.amount=e.amount AND p.kind='provider_paid')
  THEN RAISE EXCEPTION 'Cannot close; order changed or payment was observed'; END IF;
  INSERT INTO public.ordinary_payment_review_events(order_id,reference,amount,kind,actor_id,evidence_reference,note,evidence_id)
    VALUES(o.id,e.reference,e.amount,'provider_support_closed',e.actor_id,e.evidence_reference,'Database owner reviewed terminal provider noncollection evidence.',e.id)
    ON CONFLICT (order_id,reference,amount) WHERE kind='provider_support_closed' DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN SELECT id INTO STRICT v_id FROM public.ordinary_payment_review_events WHERE order_id=o.id AND reference=e.reference AND amount=e.amount AND kind='provider_support_closed'; END IF;
  RETURN v_id;
END $$;

-- New list is private to the trusted application server and requires an admin actor.
CREATE OR REPLACE FUNCTION public.admin_ordinary_payment_reviews(_actor uuid,_order_number text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
  IF NOT COALESCE(public.has_role(_actor,'admin'),false) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC),'[]'::jsonb) INTO result FROM (
    SELECT o.id AS order_id,o.order_number,o.created_at,o.payment_status,o.payment_reference AS reference,
      o.total-COALESCE(o.store_credit_applied,0) AS amount,
      public.ordinary_payment_support_closed(o.id,o.payment_reference,o.total-COALESCE(o.store_credit_applied,0)) AS support_closed,
      COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC) FROM (
        SELECT id,kind,evidence_reference,note,actor_id,created_at FROM public.ordinary_payment_review_events
        WHERE order_id=o.id ORDER BY created_at DESC LIMIT 20
      ) a),'[]'::jsonb) AS events
    FROM public.orders o WHERE o.status='cancelled' AND o.payment_method='online' AND o.payment_reference IS NOT NULL
      AND (o.payment_status='pending' OR EXISTS(SELECT 1 FROM public.ordinary_payment_review_events e WHERE e.order_id=o.id))
      AND (trim(_order_number)='' OR o.order_number=trim(_order_number))
      AND public.ordinary_cancelled_reviewable(o.id)
    ORDER BY o.created_at DESC LIMIT 50
  ) t;
  RETURN result;
END $$;

REVOKE ALL ON FUNCTION public.ordinary_cancelled_reviewable(uuid),public.ordinary_payment_support_closed(uuid,text,numeric),
 public.ordinary_payment_blocks_mobile(uuid),public.admin_ordinary_payment_event(uuid,uuid,text,numeric,text,text,text),
 public.owner_close_ordinary_nonpayment(uuid,text),public.admin_ordinary_payment_reviews(uuid,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ordinary_payment_blocks_mobile(uuid),public.admin_ordinary_payment_event(uuid,uuid,text,numeric,text,text,text),
 public.admin_ordinary_payment_reviews(uuid,text),public.ordinary_cancelled_reviewable(uuid) TO service_role;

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
  IF public.ordinary_payment_blocks_mobile(NEW.user_id) THEN
    RAISE EXCEPTION 'Resolve the previous payment before starting another';
  END IF;
  RETURN NEW;
END; $$;


REVOKE ALL ON FUNCTION public.mobile_payment_claim_guard() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;

-- All five flags should be true. No actual payments or historical status edits.
SELECT NOT (SELECT enabled FROM public.mobile_payment_config WHERE id=1) AS pilot_disabled,
 (SELECT relrowsecurity FROM pg_class WHERE oid='public.ordinary_payment_review_events'::regclass) AS review_rls_enabled,
 NOT has_table_privilege('authenticated','public.ordinary_payment_review_events','SELECT') AND NOT has_table_privilege('anon','public.ordinary_payment_review_events','SELECT') AS customer_read_blocked,
 NOT has_table_privilege('service_role','public.ordinary_payment_review_events','INSERT') AND NOT has_table_privilege('service_role','public.ordinary_payment_review_events','UPDATE') AND NOT has_table_privilege('service_role','public.ordinary_payment_review_events','DELETE') AS ledger_write_private,
 NOT has_function_privilege('service_role','public.owner_close_ordinary_nonpayment(uuid,text)','EXECUTE') AND NOT has_function_privilege('authenticated','public.owner_close_ordinary_nonpayment(uuid,text)','EXECUTE') AS owner_closure_private;
