-- Phase 3B: TEST running bills and checkout request. No real orders, stock, SMS or payments.
BEGIN;
CREATE TABLE IF NOT EXISTS public.dine_in_bill_pilot(
 seller_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS public.dine_in_test_bills(
 visit_id uuid PRIMARY KEY, seller_id uuid NOT NULL REFERENCES auth.users(id),
 table_id uuid NOT NULL, table_label text NOT NULL,
 ticket_ids uuid[] NOT NULL CHECK(cardinality(ticket_ids) BETWEEN 1 AND 10),
 amount numeric(12,2) NOT NULL CHECK(amount>0 AND amount<=1000),
 state text NOT NULL DEFAULT 'requested' CHECK(state IN ('requested','closed_test')),
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 closed_at timestamptz, closed_by uuid,
 CHECK((state='closed_test')=(closed_at IS NOT NULL AND closed_by IS NOT NULL))
);
ALTER TABLE public.dine_in_bill_pilot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dine_in_test_bills ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dine_in_bill_pilot,public.dine_in_test_bills FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.dine_in_bill_enabled(_seller uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT public.dine_in_kitchen_enabled(_seller) AND EXISTS(SELECT 1 FROM public.dine_in_bill_pilot WHERE seller_id=_seller AND enabled);
$$;
CREATE OR REPLACE FUNCTION public.dine_in_test_bill_summary(_visit uuid,_seller uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('enabled',public.dine_in_bill_enabled(_seller),'payments_enabled',false,
 'running_total',COALESCE(sum(k.total) FILTER(WHERE k.state<>'cancelled'),0),
 'served_total',COALESCE(sum(k.total) FILTER(WHERE k.state='served'),0),
 'pending_count',count(*) FILTER(WHERE k.state NOT IN ('served','cancelled')),
 'bill',(SELECT jsonb_build_object('visit_id',b.visit_id,'state',b.state,'amount',b.amount,'requested_at',b.requested_at,'closed_at',b.closed_at)
 FROM public.dine_in_test_bills b WHERE b.visit_id=_visit AND b.seller_id=_seller))
 FROM public.dine_in_kitchen_tickets k WHERE k.visit_id=_visit AND k.seller_id=_seller;
$$;
CREATE OR REPLACE FUNCTION public.dine_in_guest_bill(_token uuid,_slug text,_secret uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN public.dine_in_test_bill_summary(v.visit_id,v.seller_id);
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_request_test_bill(_token uuid,_slug text,_secret uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record; DECLARE existing public.dine_in_test_bills%ROWTYPE; DECLARE v_total numeric; DECLARE ids uuid[];
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RAISE EXCEPTION 'Check in again'; END IF;
 -- Serialize with new orders and QR/table revocation. Lock pilot rows before tickets.
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=v.seller_id FOR UPDATE;
 PERFORM 1 FROM public.dine_in_tables WHERE id=v.table_id FOR UPDATE;
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RAISE EXCEPTION 'Check in again'; END IF;
 SELECT * INTO existing FROM public.dine_in_test_bills WHERE visit_id=v.visit_id AND seller_id=v.seller_id;
 IF FOUND THEN RETURN public.dine_in_test_bill_summary(v.visit_id,v.seller_id); END IF;
 PERFORM 1 FROM public.dine_in_kitchen_pilot WHERE seller_id=v.seller_id AND enabled FOR UPDATE;
 PERFORM 1 FROM public.dine_in_bill_pilot WHERE seller_id=v.seller_id AND enabled FOR UPDATE;
 IF NOT public.dine_in_bill_enabled(v.seller_id) THEN RAISE EXCEPTION 'Test checkout disabled'; END IF;
 PERFORM 1 FROM public.dine_in_kitchen_tickets WHERE visit_id=v.visit_id AND seller_id=v.seller_id ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.dine_in_kitchen_tickets WHERE visit_id=v.visit_id AND seller_id=v.seller_id AND state NOT IN ('served','cancelled')) THEN RAISE EXCEPTION 'Wait until all test tickets are served or cancelled'; END IF;
 SELECT sum(k.total),array_agg(k.id ORDER BY k.id) INTO v_total,ids FROM public.dine_in_kitchen_tickets k WHERE k.visit_id=v.visit_id AND k.seller_id=v.seller_id AND k.state='served';
 IF v_total IS NULL OR v_total<=0 OR v_total>1000 THEN RAISE EXCEPTION 'No eligible served test tickets'; END IF;
 INSERT INTO public.dine_in_test_bills(visit_id,seller_id,table_id,table_label,ticket_ids,amount)
 VALUES(v.visit_id,v.seller_id,v.table_id,v.table_label,ids,v_total);
 RETURN public.dine_in_test_bill_summary(v.visit_id,v.seller_id);
END $$;
-- Never allows a new ticket on an already-requested visit, even if the browser is stale.
-- Existing exact request retries through the kitchen RPC return the original ticket before inserting.
CREATE OR REPLACE FUNCTION public.dine_in_guard_billed_ticket()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.dine_in_test_bills WHERE visit_id=NEW.visit_id) THEN RAISE EXCEPTION 'Test bill already requested'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS dine_in_guard_billed_ticket ON public.dine_in_kitchen_tickets;
CREATE TRIGGER dine_in_guard_billed_ticket BEFORE INSERT ON public.dine_in_kitchen_tickets FOR EACH ROW EXECUTE FUNCTION public.dine_in_guard_billed_ticket();

CREATE OR REPLACE FUNCTION public.dine_in_owner_test_bills()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('enabled',public.dine_in_bill_enabled(auth.uid()),'payments_enabled',false,'bills',COALESCE((
 SELECT jsonb_agg(jsonb_build_object('visit_id',b.visit_id,'table_label',b.table_label,'amount',b.amount,'state',b.state,'requested_at',b.requested_at,'closed_at',b.closed_at) ORDER BY b.requested_at DESC)
 FROM (SELECT * FROM public.dine_in_test_bills WHERE seller_id=auth.uid() ORDER BY requested_at DESC LIMIT 100) b),'[]'::jsonb));
$$;
CREATE OR REPLACE FUNCTION public.dine_in_owner_close_test_bill(_visit uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b public.dine_in_test_bills%ROWTYPE;
BEGIN
 SELECT * INTO b FROM public.dine_in_test_bills WHERE visit_id=_visit AND seller_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Test bill unavailable'; END IF;
 IF b.state='closed_test' THEN RETURN true; END IF;
 -- Closing a test is never payment confirmation. Permit owner cleanup after pilot expiry.
 UPDATE public.dine_in_test_bills SET state='closed_test',closed_at=clock_timestamp(),closed_by=auth.uid() WHERE visit_id=_visit;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.dine_in_bill_enabled(uuid),public.dine_in_test_bill_summary(uuid,uuid),public.dine_in_guest_bill(uuid,text,uuid),public.dine_in_request_test_bill(uuid,text,uuid),public.dine_in_guard_billed_ticket(),public.dine_in_owner_test_bills(),public.dine_in_owner_close_test_bill(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_guest_bill(uuid,text,uuid),public.dine_in_request_test_bill(uuid,text,uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dine_in_owner_test_bills(),public.dine_in_owner_close_test_bill(uuid) TO authenticated;
COMMIT;
SELECT (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.dine_in_bill_pilot'::regclass,'public.dine_in_test_bills'::regclass)) AS rls_enabled,
 NOT has_table_privilege('authenticated','public.dine_in_bill_pilot','UPDATE') AND NOT has_table_privilege('anon','public.dine_in_test_bills','INSERT') AND NOT has_table_privilege('authenticated','public.dine_in_test_bills','UPDATE') AS direct_writes_blocked,
 NOT has_table_privilege('anon','public.dine_in_test_bills','SELECT') AND NOT has_table_privilege('authenticated','public.dine_in_test_bills','SELECT') AS bills_private,
 NOT has_function_privilege('anon','public.dine_in_owner_close_test_bill(uuid)','EXECUTE') AS guest_close_blocked,
 NOT has_function_privilege('authenticated','public.dine_in_test_bill_summary(uuid,uuid)','EXECUTE') AS helper_private,
 NOT EXISTS(SELECT 1 FROM public.dine_in_bill_pilot WHERE enabled) AS bill_pilot_disabled,
 NOT EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) AS kitchen_pilot_disabled;
