-- Apply after dine-in-direct-cash.sql. No activation or provider calls.
BEGIN;
ALTER TABLE public.dine_in_live_config ADD COLUMN IF NOT EXISTS prepaid_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.dine_in_direct_requests DROP CONSTRAINT IF EXISTS dine_in_direct_requests_state_check;
ALTER TABLE public.dine_in_direct_requests ADD CONSTRAINT dine_in_direct_requests_state_check CHECK(state IN ('pending','accepted','declined','expired','prepay'));

CREATE TABLE IF NOT EXISTS public.dine_in_prepay(
 request_id uuid PRIMARY KEY REFERENCES public.dine_in_direct_requests(id),
 reference text UNIQUE NOT NULL DEFAULT ('KVP-'||replace(gen_random_uuid()::text,'-','')) CHECK(reference ~ '^KVP-[a-f0-9]{32}$'),
 table_id uuid NOT NULL, seller_id uuid NOT NULL, slug text NOT NULL,
 fee numeric(12,2) NOT NULL CHECK(fee BETWEEN 0 AND 110),
 amount numeric(12,2) NOT NULL CHECK(amount>0 AND amount<=1110),
 payer_digest text NOT NULL CHECK(payer_digest ~ '^[a-f0-9]{64}$'),
 channel text NOT NULL CHECK(channel IN ('MTN','TELECEL','AT')),
 state text NOT NULL DEFAULT 'claimed' CHECK(state IN ('claimed','failed','paid','review')),
 stage text NOT NULL DEFAULT 'initial_claimed' CHECK(stage IN ('initial_claimed','otp_ready','otp_claimed','continuation_claimed','prompt','review')),
 transaction_id text UNIQUE, verified_at timestamptz, last_poll timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(state='claimed' OR (transaction_id IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS dining_prepay_recent ON public.dine_in_prepay(created_at);
CREATE UNIQUE INDEX IF NOT EXISTS dining_one_active_prepayment ON public.dine_in_prepay(table_id) WHERE state='claimed';
ALTER TABLE public.dine_in_prepay ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dine_in_prepay FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.dining_prepaid_quote(_token uuid,_slug text,_menu numeric)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('menu',_menu,'fee',q.fee,'total',_menu+q.fee)
 FROM public.dine_in_direct_table(_token,_slug) t JOIN public.dine_in_live_config c USING(seller_id)
 CROSS JOIN LATERAL (SELECT round(_menu*c.momo_fee_percent/100+c.momo_fee_fixed,2) AS fee) q
 WHERE c.prepaid_enabled AND c.momo_enabled AND public.restaurant_assignment_feature(t.seller_id,'momo')
 AND q.fee IS NOT NULL AND _menu>0 AND _menu<=1000 AND _menu=round(_menu,2);
$$;

-- A pending debit cannot be replaced with cash or a second order at this table.
CREATE OR REPLACE FUNCTION public.dining_prepaid_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.dine_in_prepay p WHERE p.table_id=NEW.table_id AND p.state IN ('claimed','review'))
 THEN RAISE EXCEPTION 'Payment awaiting confirmation'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS dining_guard_direct ON public.dine_in_direct_requests;
CREATE TRIGGER dining_guard_direct BEFORE INSERT ON public.dine_in_direct_requests FOR EACH ROW EXECUTE FUNCTION public.dining_prepaid_guard();
DROP TRIGGER IF EXISTS dining_guard_live ON public.dine_in_live_orders;
CREATE TRIGGER dining_guard_live BEFORE INSERT ON public.dine_in_live_orders FOR EACH ROW EXECUTE FUNCTION public.dining_prepaid_guard();

CREATE OR REPLACE FUNCTION public.dining_prepaid_start(_token uuid,_slug text,_id uuid,_secret uuid,_name text,_phone text,_items jsonb,_fee numeric,_total numeric,_digest text,_channel text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p public.dine_in_prepay%ROWTYPE; r public.dine_in_direct_requests%ROWTYPE; q jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(44196,1);
 SELECT * INTO p FROM public.dine_in_prepay WHERE request_id=_id;
 IF FOUND THEN
  IF p.payer_digest IS DISTINCT FROM _digest OR p.channel IS DISTINCT FROM _channel OR p.fee IS DISTINCT FROM _fee OR p.amount IS DISTINCT FROM _total OR p.slug IS DISTINCT FROM _slug
   OR NOT EXISTS(SELECT 1 FROM public.dine_in_direct_requests d WHERE d.id=_id AND d.qr_token=_token AND d.guest_hash=sha256(convert_to(_secret::text,'UTF8')) AND d.requested_items=_items) THEN RAISE EXCEPTION 'Request unavailable'; END IF;
  RETURN jsonb_build_object('send',false);
 END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_direct_requests WHERE id=_id) THEN RAISE EXCEPTION 'Request already used'; END IF;
 PERFORM public.dine_in_direct_submit(_token,_slug,_id,_secret,_name,_phone,_items);
 SELECT * INTO STRICT r FROM public.dine_in_direct_requests WHERE id=_id;
 IF EXISTS(SELECT 1 FROM public.dine_in_direct_requests d WHERE d.table_id=r.table_id AND d.id<>_id AND d.state='pending' AND d.created_at>=now()-interval '10 minutes')
 OR EXISTS(SELECT 1 FROM public.dine_in_live_orders o WHERE o.table_id=r.table_id AND o.state NOT IN ('served','cancelled'))
 OR (SELECT count(*) FROM public.dine_in_prepay x WHERE x.payer_digest=_digest AND x.created_at>now()-interval '10 minutes')>=3 THEN RAISE EXCEPTION 'Table or payer unavailable'; END IF;
 q:=public.dining_prepaid_quote(_token,_slug,r.total);
 IF q IS NULL OR (q->>'fee')::numeric IS DISTINCT FROM _fee OR (q->>'total')::numeric IS DISTINCT FROM _total THEN RAISE EXCEPTION 'Review total'; END IF;
 UPDATE public.dine_in_direct_requests SET state='prepay' WHERE id=_id;
 INSERT INTO public.dine_in_prepay(request_id,table_id,seller_id,slug,fee,amount,payer_digest,channel)
 VALUES(_id,r.table_id,r.seller_id,_slug,_fee,_total,_digest,_channel) RETURNING * INTO p;
 RETURN jsonb_build_object('send',true,'reference',p.reference,'amount',p.amount);
END $$;

CREATE OR REPLACE FUNCTION public.dining_prepaid_step(_ref text,_from text,_to text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT coalesce((_from='initial_claimed' AND _to IN ('otp_ready','prompt','review')) OR (_from='otp_claimed' AND _to IN ('continuation_claimed','prompt','review')) OR (_from='continuation_claimed' AND _to IN ('prompt','review')),false) THEN RETURN false; END IF;
 UPDATE public.dine_in_prepay p SET stage=_to FROM public.dine_in_direct_requests r WHERE p.reference=_ref AND p.request_id=r.id AND p.stage=_from AND p.state='claimed'
 AND (_to<>'continuation_claimed' OR (p.created_at>now()-interval '10 minutes' AND public.dining_prepaid_quote(r.qr_token,p.slug,r.total) IS NOT NULL));
 RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.dining_prepaid_otp(_id uuid,_secret uuid,_digest text,_channel text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE public.dine_in_prepay p SET stage='otp_claimed' FROM public.dine_in_direct_requests r
 WHERE p.request_id=_id AND r.id=p.request_id AND r.guest_hash=sha256(convert_to(_secret::text,'UTF8'))
 AND p.payer_digest=_digest AND p.channel=_channel AND p.stage='otp_ready' AND p.state='claimed'
 AND p.created_at>now()-interval '10 minutes' AND public.dining_prepaid_quote(r.qr_token,p.slug,r.total) IS NOT NULL
 RETURNING jsonb_build_object('reference',p.reference,'amount',p.amount,'send',true);
$$;

CREATE OR REPLACE FUNCTION public.dining_prepaid_poll(_id uuid,_secret uuid)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE public.dine_in_prepay p SET last_poll=clock_timestamp() FROM public.dine_in_direct_requests r
 WHERE p.request_id=_id AND r.id=p.request_id AND r.guest_hash=sha256(convert_to(_secret::text,'UTF8'))
 AND p.state='claimed' AND (p.last_poll IS NULL OR p.last_poll<now()-interval '15 seconds')
 AND p.created_at>now()-interval '30 minutes' RETURNING p.reference;
$$;
CREATE OR REPLACE FUNCTION public.dining_prepaid_amount(_ref text)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT amount FROM public.dine_in_prepay WHERE reference=_ref;
$$;

-- Provider evidence comes only from the existing server-side status lookup.
CREATE OR REPLACE FUNCTION public.dining_prepaid_verify(_ref text,_observed text,_amount numeric,_currency text,_account boolean,_status int,_tx text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p public.dine_in_prepay%ROWTYPE; r public.dine_in_direct_requests%ROWTYPE; v uuid:=gen_random_uuid(); oid uuid:=gen_random_uuid(); item record;
BEGIN
 SELECT * INTO p FROM public.dine_in_prepay WHERE reference=_ref FOR UPDATE;
 IF NOT FOUND OR _observed IS DISTINCT FROM _ref OR _amount IS DISTINCT FROM p.amount OR _currency IS DISTINCT FROM 'GHS'
 OR _account IS DISTINCT FROM true OR _status IS NULL OR _status NOT IN(1,2) OR _tx IS NULL OR length(btrim(_tx)) NOT BETWEEN 3 AND 200 OR _tx ~ '[[:cntrl:]]'
 OR EXISTS(SELECT 1 FROM public.dine_in_prepay x WHERE x.transaction_id=_tx AND x.reference<>_ref)
 OR EXISTS(SELECT 1 FROM public.dine_in_momo_intents x WHERE x.provider_transaction_id=_tx) THEN RETURN 'unresolved'; END IF;
 IF p.state='review' THEN RETURN 'review'; END IF;
 IF p.state='paid' THEN RETURN CASE WHEN _status=1 AND p.transaction_id=_tx THEN 'already_paid' ELSE 'unresolved' END; END IF;
 IF _status=2 THEN
  IF p.state='failed' THEN RETURN CASE WHEN p.transaction_id=_tx THEN 'already_failed' ELSE 'unresolved' END; END IF;
  UPDATE public.dine_in_prepay SET state='failed',transaction_id=_tx,verified_at=clock_timestamp() WHERE reference=_ref;
  UPDATE public.dine_in_direct_requests SET state='declined',phone=NULL,customer_name=NULL WHERE id=p.request_id;
  RETURN 'failed';
 END IF;
 -- Preserve successful collection even when the restaurant can no longer fulfil it.
 UPDATE public.dine_in_prepay SET state='review',transaction_id=_tx,verified_at=clock_timestamp() WHERE reference=_ref;
 IF p.state='failed' OR p.created_at<now()-interval '10 minutes' THEN RETURN 'review'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=p.seller_id FOR UPDATE;
 PERFORM 1 FROM public.dine_in_tables WHERE id=p.table_id FOR UPDATE;
 SELECT * INTO STRICT r FROM public.dine_in_direct_requests WHERE id=p.request_id FOR UPDATE;
 IF r.state<>'prepay' OR r.total+p.fee<>p.amount OR public.dining_prepaid_quote(r.qr_token,p.slug,r.total) IS NULL
 OR EXISTS(SELECT 1 FROM public.dine_in_live_orders o WHERE o.table_id=p.table_id AND o.state NOT IN ('served','cancelled')) THEN RETURN 'review'; END IF;
 BEGIN
  FOR item IN SELECT (x->>'product_id')::uuid AS pid,sum((x->>'qty')::int)::int AS units FROM jsonb_array_elements(r.items) e(x) GROUP BY 1 ORDER BY 1 LOOP
   UPDATE public.products SET stock=stock-item.units WHERE id=item.pid AND seller_id=p.seller_id AND stock>=item.units AND product_type='food' AND approval_status='approved';
   IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable item'; END IF;
  END LOOP;
  UPDATE public.dine_in_prepay SET state='paid' WHERE reference=_ref;
  INSERT INTO public.dine_in_live_orders(id,visit_id,table_id,seller_id,table_label,dining_category,request_id,requested_items,items,total,state)
  VALUES(oid,v,r.table_id,r.seller_id,r.table_label,r.dining_category,r.id,r.requested_items,r.items,r.total,'preparing');
  INSERT INTO public.dine_in_live_events(order_id,state,actor) VALUES(oid,'received',NULL),(oid,'preparing',NULL);
  INSERT INTO public.dine_in_live_bills(visit_id,seller_id,table_id,table_label,order_ids,amount,state,received_at)
  VALUES(v,r.seller_id,r.table_id,r.table_label,ARRAY[oid],r.total,'momo_received',clock_timestamp());
  UPDATE public.dine_in_direct_requests SET state='accepted',live_order_id=oid,visit_id=v WHERE id=r.id;
 EXCEPTION WHEN OTHERS THEN RETURN 'review';
 END;
 RETURN 'paid';
END $$;

CREATE OR REPLACE FUNCTION public.dining_prepaid_status(_id uuid,_secret uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',r.id,'table_label',r.table_label,'items',r.items,'total',r.total,'fee',p.fee,'amount',p.amount,
 'reference',p.reference,'stage',p.stage,'channel',p.channel,'paid_at',p.verified_at,'prepaid',true,
 'state',CASE WHEN p.state='paid' THEN o.state ELSE p.state END,'verified',p.state='paid')
 FROM public.dine_in_prepay p JOIN public.dine_in_direct_requests r ON r.id=p.request_id LEFT JOIN public.dine_in_live_orders o ON o.id=r.live_order_id
 WHERE p.request_id=_id AND r.guest_hash=sha256(convert_to(_secret::text,'UTF8'));
$$;
CREATE OR REPLACE FUNCTION public.dine_in_direct_owner_state()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('enabled',EXISTS(SELECT 1 FROM public.dine_in_live_config c WHERE c.seller_id=auth.uid() AND c.direct_enabled AND public.dine_in_live_enabled(c.seller_id)),
 'payments',COALESCE((SELECT jsonb_agg(jsonb_build_object('reference',p.reference,'state',p.state,'label',r.table_label,'amount',p.amount,'created',p.created_at) ORDER BY p.created_at DESC) FROM public.dine_in_prepay p JOIN public.dine_in_direct_requests r ON r.id=p.request_id WHERE p.seller_id=auth.uid() AND p.state IN ('claimed','review')),'[]'::jsonb),
 'requests',COALESCE((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.created_at) FROM (
 SELECT r.id,r.table_label,r.dining_category,r.items,r.total,r.created_at,r.customer_name,r.phone,r.state
 FROM public.dine_in_direct_requests r WHERE r.seller_id=auth.uid() AND r.state='pending' AND r.created_at>=now()-interval '10 minutes'
 ORDER BY r.created_at LIMIT 100) q),'[]'::jsonb),
 'contacts',COALESCE((SELECT jsonb_agg(jsonb_build_object('prepaid',EXISTS(SELECT 1 FROM public.dine_in_prepay p WHERE p.request_id=r.id AND p.state='paid'),'order_id',r.live_order_id,'name',CASE WHEN r.created_at>=now()-interval '24 hours' THEN r.customer_name END,'phone',CASE WHEN r.created_at>=now()-interval '24 hours' THEN r.phone END))
 FROM public.dine_in_direct_requests r JOIN public.dine_in_live_orders o ON o.id=r.live_order_id
 WHERE r.seller_id=auth.uid() AND r.state='accepted' AND o.state<>'cancelled'
 AND (NOT EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=r.visit_id AND b.state IN ('cash_received','momo_received')) OR (o.state<>'served' AND EXISTS(SELECT 1 FROM public.dine_in_prepay p WHERE p.request_id=r.id AND p.state='paid')))),'[]'::jsonb));
$$;
CREATE OR REPLACE FUNCTION public.dine_in_direct_cleanup()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE public.dine_in_direct_requests SET state='expired',customer_name=NULL,phone=NULL WHERE state='pending' AND created_at<now()-interval '10 minutes';
 UPDATE public.dine_in_direct_requests r SET customer_name=NULL,phone=NULL WHERE (r.customer_name IS NOT NULL OR r.phone IS NOT NULL) AND
 (r.created_at<now()-interval '24 hours' OR r.state IN ('declined','expired') OR EXISTS(SELECT 1 FROM public.dine_in_live_orders o WHERE o.id=r.live_order_id AND o.state='cancelled') OR EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=r.visit_id AND (b.state='cash_received' OR (b.state='momo_received' AND EXISTS(SELECT 1 FROM public.dine_in_live_orders x WHERE x.id=r.live_order_id AND x.state='served')))));
END $$;
REVOKE ALL ON FUNCTION public.dining_prepaid_quote(uuid,text,numeric),
 public.dining_prepaid_start(uuid,text,uuid,uuid,text,text,jsonb,numeric,numeric,text,text),
 public.dining_prepaid_step(text,text,text),
 public.dining_prepaid_otp(uuid,uuid,text,text),
 public.dining_prepaid_poll(uuid,uuid),
 public.dining_prepaid_amount(text),
 public.dining_prepaid_verify(text,text,numeric,text,boolean,integer,text),
 public.dining_prepaid_status(uuid,uuid),public.dining_prepaid_guard() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dining_prepaid_quote(uuid,text,numeric),
 public.dining_prepaid_start(uuid,text,uuid,uuid,text,text,jsonb,numeric,numeric,text,text),
 public.dining_prepaid_step(text,text,text),
 public.dining_prepaid_otp(uuid,uuid,text,text),
 public.dining_prepaid_poll(uuid,uuid),
 public.dining_prepaid_amount(text),
 public.dining_prepaid_verify(text,text,numeric,text,boolean,integer,text),
 public.dining_prepaid_status(uuid,uuid) TO service_role;
COMMIT;
SELECT NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE prepaid_enabled OR momo_enabled OR ordering_enabled OR direct_enabled) AS pilots_disabled,
 (SELECT relrowsecurity FROM pg_class WHERE oid='public.dine_in_prepay'::regclass) AS rls_enabled,
 NOT has_table_privilege('anon','public.dine_in_prepay','SELECT') AND NOT has_table_privilege('authenticated','public.dine_in_prepay','UPDATE') AS ledger_private,
 NOT has_function_privilege('authenticated','public.dining_prepaid_verify(text,text,numeric,text,boolean,integer,text)','EXECUTE') AND NOT has_function_privilege('anon','public.dining_prepaid_verify(text,text,numeric,text,boolean,integer,text)','EXECUTE') AS guest_verification_blocked,
 has_function_privilege('service_role','public.dining_prepaid_verify(text,text,numeric,text,boolean,integer,text)','EXECUTE') AS trusted_verification,
 NOT EXISTS(SELECT 1 FROM public.dine_in_prepay) AS no_collections;