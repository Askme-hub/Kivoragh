-- 0060: reconcile prepaid carrier cost separately from seller product escrow
-- and station handling fees. No provider calls, no commission or markup.
BEGIN;
ALTER TABLE public.pickup_settings ADD COLUMN transport_settlement_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE public.pickup_transport_claims (
 order_id uuid PRIMARY KEY REFERENCES public.pickup_order_assignments(order_id) ON DELETE RESTRICT,
 seller_id uuid NOT NULL,
 station_id uuid NOT NULL REFERENCES public.pickup_stations(id) ON DELETE RESTRICT,
 quoted_amount numeric(10,2) NOT NULL CHECK(quoted_amount>0 AND quoted_amount<=10000),
 actual_amount numeric(10,2) NOT NULL CHECK(actual_amount BETWEEN 0 AND 10000),
 carrier_name text NOT NULL,
 booking_reference text NOT NULL,
 receipt_reference text NOT NULL CHECK(char_length(receipt_reference) BETWEEN 3 AND 100),
 evidence_note text NOT NULL CHECK(char_length(evidence_note) BETWEEN 5 AND 500),
 network text NOT NULL CHECK(network IN ('MTN','TELECEL','AT')),
 account_name text NOT NULL CHECK(char_length(account_name) BETWEEN 2 AND 100),
 account_number text NOT NULL CHECK(length(account_number)=10 AND left(account_number,1)='0' AND translate(account_number,'0123456789','')=''),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Consolidated receipts need a future allocation workflow, not repeated claims.
CREATE UNIQUE INDEX pickup_transport_receipt_once ON public.pickup_transport_claims(lower(trim(carrier_name)),upper(trim(receipt_reference)));
CREATE INDEX pickup_transport_claims_seller_idx ON public.pickup_transport_claims(seller_id,created_at DESC);
CREATE TABLE public.pickup_transport_claim_events (
 order_id uuid NOT NULL REFERENCES public.pickup_transport_claims(order_id) ON DELETE RESTRICT,
 status text NOT NULL CHECK(status IN ('approved','processing','paid','rejected')),
 actor_id uuid NOT NULL,
 note text NOT NULL CHECK(char_length(note) BETWEEN 5 AND 500),
 payout_reference text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(order_id,status),
 CHECK((status='paid')=(payout_reference IS NOT NULL)),
 UNIQUE(payout_reference)
);
ALTER TABLE public.pickup_transport_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_transport_claim_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_transport_claims,public.pickup_transport_claim_events FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER pickup_transport_claim_immutable BEFORE UPDATE OR DELETE ON public.pickup_transport_claims
 FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_transport_claim_no_truncate BEFORE TRUNCATE ON public.pickup_transport_claims
 FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_transport_claim_event_immutable BEFORE UPDATE OR DELETE ON public.pickup_transport_claim_events
 FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_transport_claim_event_no_truncate BEFORE TRUNCATE ON public.pickup_transport_claim_events
 FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();

-- Share payout references between the two partner manual payout pathways.
CREATE TABLE public.pickup_manual_payout_references (
 reference text PRIMARY KEY,
 source text NOT NULL CHECK(source IN ('station_withdrawal','transport_reimbursement')),
 source_id uuid NOT NULL,
 UNIQUE(source,source_id)
);
ALTER TABLE public.pickup_manual_payout_references ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_manual_payout_references FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER pickup_manual_reference_immutable BEFORE UPDATE OR DELETE ON public.pickup_manual_payout_references
 FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_manual_reference_no_truncate BEFORE TRUNCATE ON public.pickup_manual_payout_references
 FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();
INSERT INTO public.pickup_manual_payout_references(reference,source,source_id)
 SELECT upper(trim(payout_reference)),'station_withdrawal',id FROM public.pickup_station_withdrawals WHERE status='paid';
CREATE FUNCTION public.pickup_register_manual_payout_reference()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.status='paid' THEN
   IF TG_TABLE_NAME='pickup_station_withdrawals' THEN
     IF OLD.status='paid' THEN RETURN NEW; END IF;
     INSERT INTO public.pickup_manual_payout_references(reference,source,source_id)
      VALUES(upper(trim(NEW.payout_reference)),'station_withdrawal',NEW.id);
   ELSE
     INSERT INTO public.pickup_manual_payout_references(reference,source,source_id)
      VALUES(upper(trim(NEW.payout_reference)),'transport_reimbursement',NEW.order_id);
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pickup_station_register_paid_reference AFTER UPDATE OF status ON public.pickup_station_withdrawals
 FOR EACH ROW EXECUTE FUNCTION public.pickup_register_manual_payout_reference();
CREATE TRIGGER pickup_transport_register_paid_reference AFTER INSERT ON public.pickup_transport_claim_events
 FOR EACH ROW EXECUTE FUNCTION public.pickup_register_manual_payout_reference();

CREATE FUNCTION public.pickup_transport_claim_status(_order_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT status FROM public.pickup_transport_claim_events WHERE order_id=_order_id
 ORDER BY CASE status WHEN 'paid' THEN 4 WHEN 'rejected' THEN 4 WHEN 'processing' THEN 3 ELSE 2 END DESC LIMIT 1),'pending');
$$;
CREATE FUNCTION public.pickup_transport_reimbursement_eligible(_order_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(
  SELECT 1 FROM public.pickup_order_assignments a
  JOIN public.orders o ON o.id=a.order_id AND o.user_id=a.customer_id
  JOIN public.pickup_payment_requests r ON r.order_id=o.id AND r.customer_id=a.customer_id AND r.reference=o.payment_reference
  JOIN public.pickup_parcels p ON p.order_id=a.order_id AND p.seller_id=a.seller_id AND p.station_id=a.station_id
    AND p.partnership_id=a.partnership_id AND p.accepted_offer_id=a.accepted_offer_id AND p.status='received'
  JOIN public.pickup_collection_proofs c ON c.parcel_id=p.id AND c.customer_id=a.customer_id
  WHERE a.order_id=_order_id AND a.transport_fee>0 AND o.status='delivered' AND o.payment_status='paid'
    AND o.payment_method='online' AND o.refund_status='none' AND o.total=a.order_total AND o.amount_paid=a.order_total
    AND r.amount=a.order_total AND o.store_credit_applied=0 AND c.collected_at+interval '48 hours'<=now()
    AND NOT EXISTS(SELECT 1 FROM public.order_issues i WHERE i.order_id=o.id AND i.status='open')
 );
$$;
CREATE FUNCTION public.pickup_submit_transport_claim(_order_id uuid,_actual_amount numeric,_receipt_reference text,
 _evidence_note text,_network text,_account_name text,_account_number text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_a public.pickup_order_assignments%ROWTYPE; v_q public.pickup_transport_quotes%ROWTYPE; v_c public.pickup_transport_claims%ROWTYPE; v_num text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT * INTO v_a FROM public.pickup_order_assignments WHERE order_id=_order_id AND seller_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Transport order unavailable'; END IF;
 PERFORM 1 FROM public.orders WHERE id=_order_id FOR UPDATE;
 SELECT * INTO v_q FROM public.pickup_transport_quotes WHERE id=v_a.quote_id;
 IF _actual_amount IS NULL OR _actual_amount='NaN'::numeric OR _actual_amount NOT BETWEEN 0 AND 10000 OR _actual_amount<>round(_actual_amount,2)
   OR char_length(trim(coalesce(_receipt_reference,''))) NOT BETWEEN 3 AND 100
   OR char_length(trim(coalesce(_evidence_note,''))) NOT BETWEEN 5 AND 500
   OR _network IS NULL OR _network NOT IN ('MTN','TELECEL','AT')
   OR char_length(trim(coalesce(_account_name,''))) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'Invalid transport claim details'; END IF;
 v_num:=translate(trim(coalesce(_account_number,'')),'+ -()','');
 IF length(v_num)=12 AND left(v_num,3)='233' THEN v_num:='0'||substr(v_num,4); END IF;
 IF length(v_num)<>10 OR left(v_num,1)<>'0' OR translate(v_num,'0123456789','')<>'' THEN RAISE EXCEPTION 'Invalid Ghana mobile money number'; END IF;
 SELECT * INTO v_c FROM public.pickup_transport_claims WHERE order_id=_order_id;
 IF FOUND THEN
   IF ROW(v_c.actual_amount,v_c.receipt_reference,v_c.evidence_note,v_c.network,v_c.account_name,v_c.account_number)
     IS DISTINCT FROM ROW(_actual_amount,upper(trim(_receipt_reference)),trim(_evidence_note),_network,trim(_account_name),v_num)
     THEN RAISE EXCEPTION 'Transport claim details are locked'; END IF;
   RETURN 'already_submitted';
 END IF;
 PERFORM 1 FROM public.pickup_settings WHERE id=true AND transport_settlement_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Transport settlement is disabled'; END IF;
 IF NOT public.is_approved_seller(auth.uid()) OR v_a.transport_fee<=0 OR v_q.transport_fee IS DISTINCT FROM v_a.transport_fee
   OR v_q.carrier_name IS NULL OR v_q.carrier_reference IS NULL
   OR NOT EXISTS(SELECT 1 FROM public.pickup_station_earnings e JOIN public.orders o ON o.id=e.order_id
     WHERE e.order_id=_order_id AND o.status='delivered' AND o.payment_status='paid' AND o.refund_status='none')
 THEN RAISE EXCEPTION 'Verified completed transport order required'; END IF;
 INSERT INTO public.pickup_transport_claims(order_id,seller_id,station_id,quoted_amount,actual_amount,carrier_name,booking_reference,
  receipt_reference,evidence_note,network,account_name,account_number)
 VALUES(_order_id,auth.uid(),v_a.station_id,v_a.transport_fee,_actual_amount,v_q.carrier_name,v_q.carrier_reference,
  upper(trim(_receipt_reference)),trim(_evidence_note),_network,trim(_account_name),v_num);
 RETURN 'submitted';
END $$;

-- Admin must independently verify the seller actually paid the carrier.
-- A different actual cost requires refund/variance review, never an automatic
-- extra charge or credit. Initial workflow only pays exact matching claims.
CREATE FUNCTION public.pickup_admin_decide_transport_claim(_order_id uuid,_decision text,_note text,_reference text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_c public.pickup_transport_claims%ROWTYPE; v_status text; v_ref text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 IF _decision IS NULL OR _decision NOT IN ('approved','processing','paid','rejected') THEN RAISE EXCEPTION 'Invalid transport decision'; END IF;
 PERFORM 1 FROM public.orders WHERE id=_order_id FOR UPDATE;
 SELECT * INTO v_c FROM public.pickup_transport_claims WHERE order_id=_order_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Transport claim unavailable'; END IF;
 IF v_c.seller_id=auth.uid() THEN RAISE EXCEPTION 'Independent administrator required'; END IF;
 v_status:=public.pickup_transport_claim_status(_order_id); v_ref:=upper(trim(coalesce(_reference,'')));
 IF v_status=_decision THEN
   IF _decision='paid' AND NOT EXISTS(SELECT 1 FROM public.pickup_transport_claim_events WHERE order_id=_order_id AND status='paid' AND payout_reference=v_ref)
   THEN RAISE EXCEPTION 'Payout reference mismatch'; END IF;
   RETURN 'already_'||_decision;
 END IF;
 IF char_length(trim(coalesce(_note,''))) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'Enter a review note of 5 to 500 characters'; END IF;
 IF NOT ((_decision='approved' AND v_status='pending') OR (_decision='processing' AND v_status='approved')
 OR (_decision='rejected' AND v_status IN ('pending','approved')) OR (_decision='paid' AND v_status='processing'))
 THEN RAISE EXCEPTION 'Invalid transport transition; reconcile any possible transfer'; END IF;
 IF _decision IN ('approved','processing') THEN
   PERFORM 1 FROM public.pickup_settings WHERE id=true AND transport_settlement_enabled FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Transport settlement is disabled'; END IF;
   IF v_c.actual_amount IS DISTINCT FROM v_c.quoted_amount THEN RAISE EXCEPTION 'Transport variance requires separate reconciliation'; END IF;
   IF NOT public.pickup_transport_reimbursement_eligible(_order_id) THEN RAISE EXCEPTION 'Transport claim is not eligible for release'; END IF;
 END IF;
 IF _decision='paid' AND (char_length(v_ref) NOT BETWEEN 5 AND 100 OR translate(v_ref,'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_/','')<>'')
 THEN RAISE EXCEPTION 'Enter the verified external payout reference'; END IF;
 INSERT INTO public.pickup_transport_claim_events(order_id,status,actor_id,note,payout_reference)
 VALUES(_order_id,_decision,auth.uid(),trim(_note),CASE WHEN _decision='paid' THEN v_ref ELSE NULL END);
 RETURN _decision;
END $$;

CREATE FUNCTION public.pickup_transport_settlement_workspace(_station_id uuid DEFAULT NULL,_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_admin boolean; v_enabled boolean; v_rows jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 v_admin:=public.has_role(auth.uid(),'admin');
 IF NOT v_admin AND NOT public.is_approved_seller(auth.uid()) THEN RAISE EXCEPTION 'Seller access required'; END IF;
 IF _offset IS NULL OR _offset NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'Invalid transport page'; END IF;
 IF v_admin AND _station_id IS NULL THEN RAISE EXCEPTION 'Select a station'; END IF;
 SELECT transport_settlement_enabled INTO v_enabled FROM public.pickup_settings WHERE id=true;
 SELECT coalesce(jsonb_agg(x.data ORDER BY x.created_at DESC,x.order_id DESC),'[]'::jsonb) INTO v_rows FROM (
  SELECT a.order_id,a.created_at,jsonb_build_object('order_id',a.order_id,'order_number',o.order_number,'station_name',a.station_snapshot->>'name',
    'quoted_amount',a.transport_fee,'actual_amount',c.actual_amount,'carrier_name',q.carrier_name,'booking_reference',q.carrier_reference,
    'receipt_reference',c.receipt_reference,'evidence_note',c.evidence_note,'network',c.network,'account_name',c.account_name,
    'account_number',CASE WHEN v_admin THEN c.account_number WHEN c.account_number IS NOT NULL THEN '******'||right(c.account_number,4) ELSE NULL END,
    'status',CASE WHEN a.transport_fee=0 THEN 'no_fee' WHEN c.order_id IS NULL THEN 'unclaimed' ELSE public.pickup_transport_claim_status(a.order_id) END,
    'eligible',public.pickup_transport_reimbursement_eligible(a.order_id),'payout_reference',ev.payout_reference,
    'can_claim',NOT v_admin AND c.order_id IS NULL AND a.transport_fee>0 AND o.refund_status='none' AND coalesce(v_enabled,false),
    'variance',c.actual_amount IS DISTINCT FROM c.quoted_amount AND c.order_id IS NOT NULL) AS data
  FROM public.pickup_order_assignments a JOIN public.orders o ON o.id=a.order_id
  JOIN public.pickup_station_earnings e ON e.order_id=a.order_id
  JOIN public.pickup_transport_quotes q ON q.id=a.quote_id
  LEFT JOIN public.pickup_transport_claims c ON c.order_id=a.order_id
  LEFT JOIN public.pickup_transport_claim_events ev ON ev.order_id=a.order_id AND ev.status='paid'
  WHERE (v_admin OR a.seller_id=auth.uid()) AND (_station_id IS NULL OR a.station_id=_station_id)
  ORDER BY a.created_at DESC,a.order_id DESC LIMIT 25 OFFSET _offset
 ) x;
 RETURN jsonb_build_object('enabled',coalesce(v_enabled,false),'orders',v_rows);
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_register_manual_payout_reference(),public.pickup_transport_claim_status(uuid),
 public.pickup_transport_reimbursement_eligible(uuid),public.pickup_submit_transport_claim(uuid,numeric,text,text,text,text,text),
 public.pickup_admin_decide_transport_claim(uuid,text,text,text),public.pickup_transport_settlement_workspace(uuid,integer)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_submit_transport_claim(uuid,numeric,text,text,text,text,text),
 public.pickup_admin_decide_transport_claim(uuid,text,text,text),public.pickup_transport_settlement_workspace(uuid,integer) TO authenticated;
COMMIT;
