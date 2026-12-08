-- 0059: manual station withdrawals; no provider calls or automatic payouts.
BEGIN;
ALTER TABLE public.pickup_settings ADD COLUMN station_withdrawals_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE public.pickup_station_withdrawals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 station_id uuid NOT NULL REFERENCES public.pickup_stations(id) ON DELETE RESTRICT,
 owner_id uuid NOT NULL,
 request_key uuid NOT NULL,
 amount numeric(12,2) NOT NULL CHECK(amount>0 AND amount<=10000000),
 network text NOT NULL CHECK(network IN ('MTN','TELECEL','AT')),
 account_name text NOT NULL CHECK(char_length(account_name) BETWEEN 2 AND 100),
 account_number text NOT NULL CHECK(length(account_number)=10 AND left(account_number,1)='0' AND translate(account_number,'0123456789','')=''),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','processing','paid','rejected')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 payout_reference text UNIQUE,
 CHECK((status='paid')=(payout_reference IS NOT NULL)),
 UNIQUE(station_id,request_key)
);
CREATE UNIQUE INDEX pickup_station_one_active_withdrawal ON public.pickup_station_withdrawals(station_id)
 WHERE status IN ('pending','approved','processing');
CREATE INDEX pickup_station_withdrawal_history ON public.pickup_station_withdrawals(station_id,created_at DESC,id);
CREATE TABLE public.pickup_station_withdrawal_events (
 withdrawal_id uuid NOT NULL REFERENCES public.pickup_station_withdrawals(id) ON DELETE RESTRICT,
 status text NOT NULL CHECK(status IN ('pending','approved','processing','paid','rejected')),
 actor_id uuid NOT NULL,
 note text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(withdrawal_id,status)
);
ALTER TABLE public.pickup_station_withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_station_withdrawal_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_station_withdrawals,public.pickup_station_withdrawal_events FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER pickup_station_withdrawal_event_immutable BEFORE UPDATE OR DELETE ON public.pickup_station_withdrawal_events
 FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_station_withdrawal_events_no_truncate BEFORE TRUNCATE ON public.pickup_station_withdrawal_events
 FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_station_withdrawals_no_delete BEFORE DELETE OR TRUNCATE ON public.pickup_station_withdrawals
 FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();

-- Internal balance calculation; all withdrawals and manual decisions lock the
-- station first. Paid and active reservations are deducted exactly once.
CREATE FUNCTION public.pickup_station_withdrawal_totals(_station_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH fees AS (
 SELECT coalesce(sum(e.amount),0) AS released,
   coalesce(bool_or(NOT public.pickup_station_earning_eligible(e.order_id)),false) AS frozen
 FROM public.pickup_station_earnings e JOIN public.pickup_station_earning_releases r ON r.order_id=e.order_id
 WHERE e.station_id=_station_id
 ), withdrawals AS (
 SELECT coalesce(sum(amount) FILTER(WHERE status IN ('pending','approved','processing')),0) AS reserved,
   coalesce(sum(amount) FILTER(WHERE status='paid'),0) AS paid
 FROM public.pickup_station_withdrawals WHERE station_id=_station_id
 )
 SELECT jsonb_build_object('released_total',released,'reserved_balance',reserved,'paid_total',paid,
   'available_balance',released-reserved-paid,'dispute_hold',frozen)
 FROM fees CROSS JOIN withdrawals;
$$;

CREATE FUNCTION public.pickup_request_station_withdrawal(_station_id uuid,_request_key uuid,_amount numeric,
 _network text,_account_name text,_account_number text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_s public.pickup_stations%ROWTYPE; v_w public.pickup_station_withdrawals%ROWTYPE; v_number text; v_totals jsonb; v_id uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT * INTO v_s FROM public.pickup_stations WHERE id=_station_id AND owner_user_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Station wallet unavailable'; END IF;
 IF _request_key IS NULL OR _amount IS NULL OR _amount='NaN'::numeric OR _amount<=0 OR _amount>10000000 OR _amount<>round(_amount,2)
   OR _network IS NULL OR _network NOT IN ('MTN','TELECEL','AT') OR char_length(trim(coalesce(_account_name,''))) NOT BETWEEN 2 AND 100
 THEN RAISE EXCEPTION 'Invalid withdrawal details'; END IF;
 v_number:=translate(trim(coalesce(_account_number,'')),'+ -()','');
 IF length(v_number)=12 AND left(v_number,3)='233' THEN v_number:='0'||substr(v_number,4); END IF;
 IF length(v_number)<>10 OR left(v_number,1)<>'0' OR translate(v_number,'0123456789','')<>'' THEN RAISE EXCEPTION 'Invalid Ghana mobile money number'; END IF;
 SELECT * INTO v_w FROM public.pickup_station_withdrawals WHERE station_id=_station_id AND request_key=_request_key;
 IF FOUND THEN
   IF ROW(v_w.owner_id,v_w.amount,v_w.network,v_w.account_name,v_w.account_number)
      IS DISTINCT FROM ROW(auth.uid(),_amount,_network,trim(_account_name),v_number) THEN RAISE EXCEPTION 'Withdrawal request details changed'; END IF;
   RETURN v_w.id;
 END IF;
 IF v_s.status IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Approved station required'; END IF;
 PERFORM 1 FROM public.pickup_settings WHERE id=true AND station_withdrawals_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Station withdrawals are disabled'; END IF;
 -- Same order lock used by issue changes; conservative freeze on any
 -- currently disputed or otherwise ineligible released earning.
 PERFORM 1 FROM public.orders o JOIN public.pickup_station_earnings e ON e.order_id=o.id
   JOIN public.pickup_station_earning_releases r ON r.order_id=e.order_id
   WHERE e.station_id=_station_id ORDER BY o.id FOR UPDATE OF o;
 v_totals:=public.pickup_station_withdrawal_totals(_station_id);
 IF (v_totals->>'dispute_hold')::boolean THEN RAISE EXCEPTION 'Station balance requires dispute review'; END IF;
 IF _amount>(v_totals->>'available_balance')::numeric THEN RAISE EXCEPTION 'Insufficient available station balance'; END IF;
 IF EXISTS(SELECT 1 FROM public.pickup_station_withdrawals WHERE station_id=_station_id AND status IN ('pending','approved','processing'))
 THEN RAISE EXCEPTION 'An existing withdrawal requires resolution'; END IF;
 INSERT INTO public.pickup_station_withdrawals(station_id,owner_id,request_key,amount,network,account_name,account_number)
 VALUES(_station_id,auth.uid(),_request_key,_amount,_network,trim(_account_name),v_number) RETURNING id INTO v_id;
 INSERT INTO public.pickup_station_withdrawal_events(withdrawal_id,status,actor_id) VALUES(v_id,'pending',auth.uid());
 RETURN v_id;
END $$;

-- 'processing' is a single-use manual transfer authorization. Do not send
-- funds after a retry or ambiguous response. Once processing, no rejection
-- or refund is allowed; an unresolved transfer remains reserved for review.
CREATE FUNCTION public.pickup_admin_decide_station_withdrawal(_withdrawal_id uuid,_decision text,_note text DEFAULT NULL,_reference text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_s public.pickup_stations%ROWTYPE; v_w public.pickup_station_withdrawals%ROWTYPE; v_station uuid; v_ref text; v_totals jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 IF _decision IS NULL OR _decision NOT IN ('approved','processing','paid','rejected') THEN RAISE EXCEPTION 'Invalid withdrawal decision'; END IF;
 SELECT station_id INTO v_station FROM public.pickup_station_withdrawals WHERE id=_withdrawal_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Withdrawal unavailable'; END IF;
 SELECT * INTO v_s FROM public.pickup_stations WHERE id=v_station FOR UPDATE;
 SELECT * INTO v_w FROM public.pickup_station_withdrawals WHERE id=_withdrawal_id FOR UPDATE;
 IF v_w.owner_id=auth.uid() OR v_s.owner_user_id=auth.uid() THEN RAISE EXCEPTION 'Independent administrator required'; END IF;
 v_ref:=upper(trim(coalesce(_reference,'')));
 IF v_w.status=_decision THEN
   IF _decision='paid' AND v_w.payout_reference IS DISTINCT FROM v_ref THEN RAISE EXCEPTION 'Payout reference mismatch'; END IF;
   RETURN 'already_'||_decision;
 END IF;
 IF char_length(trim(coalesce(_note,''))) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'Enter a review note of 5 to 500 characters'; END IF;
 IF _decision IN ('approved','processing') THEN
   IF v_s.status IS DISTINCT FROM 'approved' OR v_s.owner_user_id IS DISTINCT FROM v_w.owner_id THEN RAISE EXCEPTION 'Station requires review'; END IF;
   PERFORM 1 FROM public.pickup_settings WHERE id=true AND station_withdrawals_enabled FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Station withdrawals are disabled'; END IF;
   PERFORM 1 FROM public.orders o JOIN public.pickup_station_earnings e ON e.order_id=o.id
     JOIN public.pickup_station_earning_releases r ON r.order_id=e.order_id
     WHERE e.station_id=v_station ORDER BY o.id FOR UPDATE OF o;
   v_totals:=public.pickup_station_withdrawal_totals(v_station);
   IF (v_totals->>'dispute_hold')::boolean OR (v_totals->>'available_balance')::numeric<0 THEN RAISE EXCEPTION 'Station balance requires dispute review'; END IF;
 END IF;
 IF NOT ((_decision='approved' AND v_w.status='pending') OR (_decision='processing' AND v_w.status='approved')
   OR (_decision='rejected' AND v_w.status IN ('pending','approved')) OR (_decision='paid' AND v_w.status='processing'))
 THEN RAISE EXCEPTION 'Invalid withdrawal transition; reconcile any possible transfer'; END IF;
 IF _decision='paid' AND (char_length(v_ref) NOT BETWEEN 5 AND 100 OR translate(v_ref,'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_/','')<>'')
 THEN RAISE EXCEPTION 'Enter the verified external payout reference'; END IF;
 UPDATE public.pickup_station_withdrawals SET status=_decision,updated_at=clock_timestamp(),
   payout_reference=CASE WHEN _decision='paid' THEN v_ref ELSE NULL END WHERE id=_withdrawal_id;
 INSERT INTO public.pickup_station_withdrawal_events(withdrawal_id,status,actor_id,note)
 VALUES(_withdrawal_id,_decision,auth.uid(),trim(_note));
 RETURN _decision;
END $$;

CREATE FUNCTION public.pickup_station_withdrawal_workspace(_station_id uuid,_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_s public.pickup_stations%ROWTYPE; v_admin boolean; v_enabled boolean; v_rows jsonb; v_count bigint; v_totals jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 v_admin:=public.has_role(auth.uid(),'admin');
 SELECT * INTO v_s FROM public.pickup_stations WHERE id=_station_id AND (v_admin OR owner_user_id=auth.uid());
 IF NOT FOUND THEN RAISE EXCEPTION 'Station wallet unavailable'; END IF;
 IF _offset IS NULL OR _offset NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'Invalid withdrawal page'; END IF;
 SELECT station_withdrawals_enabled INTO v_enabled FROM public.pickup_settings WHERE id=true;
 v_totals:=public.pickup_station_withdrawal_totals(_station_id);
 SELECT count(*) INTO v_count FROM public.pickup_station_withdrawals WHERE station_id=_station_id;
 SELECT coalesce(jsonb_agg(x.data ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) INTO v_rows FROM (
 SELECT w.id,w.created_at,jsonb_build_object('id',w.id,'amount',w.amount,'network',w.network,'status',w.status,
   'account_name',w.account_name,'account_number',CASE WHEN v_admin THEN w.account_number ELSE '******'||right(w.account_number,4) END,
   'created_at',w.created_at,'updated_at',w.updated_at,'payout_reference',w.payout_reference) AS data
 FROM public.pickup_station_withdrawals w WHERE w.station_id=_station_id ORDER BY w.created_at DESC,w.id DESC LIMIT 25 OFFSET _offset
 ) x;
 RETURN v_totals||jsonb_build_object('enabled',coalesce(v_enabled,false),'can_request',coalesce(v_enabled,false) AND v_s.status='approved'
   AND v_s.owner_user_id=auth.uid() AND NOT (v_totals->>'dispute_hold')::boolean
   AND (v_totals->>'available_balance')::numeric>0
   AND NOT EXISTS(SELECT 1 FROM public.pickup_station_withdrawals WHERE station_id=_station_id AND status IN ('pending','approved','processing')),
   'count',v_count,'withdrawals',v_rows);
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_station_withdrawal_totals(uuid),
 public.pickup_request_station_withdrawal(uuid,uuid,numeric,text,text,text),
 public.pickup_admin_decide_station_withdrawal(uuid,text,text,text),public.pickup_station_withdrawal_workspace(uuid,integer)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_request_station_withdrawal(uuid,uuid,numeric,text,text,text),
 public.pickup_admin_decide_station_withdrawal(uuid,text,text,text),public.pickup_station_withdrawal_workspace(uuid,integer) TO authenticated;
COMMIT;
