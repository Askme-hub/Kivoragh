-- Phase 4B: private restaurant MoMo intent and reconciliation foundation.
-- No collection calls, no payments activated, no marketplace commissions.
BEGIN;
ALTER TABLE public.dine_in_live_config ADD COLUMN IF NOT EXISTS momo_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.dine_in_live_config ADD COLUMN IF NOT EXISTS momo_fee_percent numeric(6,3) CHECK(momo_fee_percent BETWEEN 0 AND 10);
ALTER TABLE public.dine_in_live_config ADD COLUMN IF NOT EXISTS momo_fee_fixed numeric(12,2) CHECK(momo_fee_fixed BETWEEN 0 AND 10);
-- Extend only the two checks installed in 4A; preserve existing bill data.
ALTER TABLE public.dine_in_live_bills DROP CONSTRAINT IF EXISTS dine_in_live_bills_state_check;
ALTER TABLE public.dine_in_live_bills DROP CONSTRAINT IF EXISTS dine_in_live_bills_check;
ALTER TABLE public.dine_in_live_bills DROP CONSTRAINT IF EXISTS dine_in_live_bills_payment_check;
ALTER TABLE public.dine_in_live_bills ADD CONSTRAINT dine_in_live_bills_state_check CHECK(state IN ('requested','cash_received','momo_received'));
ALTER TABLE public.dine_in_live_bills ADD CONSTRAINT dine_in_live_bills_payment_check CHECK(
 (state='requested' AND received_at IS NULL AND received_by IS NULL) OR
 (state='cash_received' AND received_at IS NOT NULL AND received_by IS NOT NULL) OR
 (state='momo_received' AND received_at IS NOT NULL AND received_by IS NULL));
CREATE TABLE IF NOT EXISTS public.dine_in_momo_intents(
 reference text PRIMARY KEY CHECK(reference ~ '^KVD-[a-f0-9]{32}$'),
 visit_id uuid NOT NULL UNIQUE REFERENCES public.dine_in_live_bills(visit_id),
 seller_id uuid NOT NULL REFERENCES auth.users(id),
 bill_amount numeric(12,2) NOT NULL CHECK(bill_amount>0 AND bill_amount<=1000),
 customer_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK(customer_fee BETWEEN 0 AND 110),
 collection_amount numeric(12,2) NOT NULL CHECK(collection_amount=bill_amount+customer_fee),
 state text NOT NULL DEFAULT 'prepared' CHECK(state IN ('prepared','claimed','paid','failed','review')),
 provider_transaction_id text UNIQUE,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 claimed_at timestamptz, resolved_at timestamptz,
 CHECK(state<>'paid' OR (provider_transaction_id IS NOT NULL AND resolved_at IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS public.dine_in_momo_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reference text NOT NULL REFERENCES public.dine_in_momo_intents(reference),
 event text NOT NULL CHECK(event IN ('prepared','claimed','verified_paid','verified_failed','late_payment_review')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.dine_in_momo_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dine_in_momo_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dine_in_momo_intents,public.dine_in_momo_events FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.dine_in_submit_live_order(_token uuid,_slug text,_secret uuid,_request_id uuid,_items jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record; DECLARE existing public.dine_in_live_orders%ROWTYPE;
DECLARE line jsonb; DECLARE pid uuid; DECLARE choices uuid[]; DECLARE qty int; DECLARE q jsonb;
DECLARE expected numeric; DECLARE subtotal numeric:=0; DECLARE result uuid;
DECLARE snapshot jsonb:='[]'::jsonb; DECLARE total_units int:=0; DECLARE reserved record;
BEGIN
 IF _request_id IS NULL OR _request_id='00000000-0000-0000-0000-000000000000' OR _items IS NULL
 OR jsonb_typeof(_items)<>'array' OR octet_length(_items::text)>24000 THEN RAISE EXCEPTION 'Invalid ticket'; END IF;
 IF jsonb_array_length(_items) NOT BETWEEN 1 AND 12 THEN RAISE EXCEPTION 'Invalid ticket size'; END IF;
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RAISE EXCEPTION 'Check in again'; END IF;
 -- Match phase 2 lock order. Serialize a visit and QR/table revocation.
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=v.seller_id FOR UPDATE;
 PERFORM 1 FROM public.dine_in_tables WHERE id=v.table_id FOR UPDATE;
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RAISE EXCEPTION 'Check in again'; END IF;
 SELECT * INTO existing FROM public.dine_in_live_orders WHERE visit_id=v.visit_id AND request_id=_request_id;
 IF FOUND THEN
  IF existing.requested_items IS DISTINCT FROM _items THEN RAISE EXCEPTION 'Request already used'; END IF;
  RETURN existing.id;
 END IF;
 -- Lock the pilot row to prevent enable/disable racing a new ticket.
 PERFORM 1 FROM public.dine_in_live_config WHERE seller_id=v.seller_id AND ordering_enabled FOR UPDATE;
 IF NOT FOUND OR NOT public.dine_in_live_enabled(v.seller_id) THEN RAISE EXCEPTION 'Live restaurant ordering disabled'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_live_bills WHERE visit_id=v.visit_id) THEN RAISE EXCEPTION 'Dining bill already locked'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_live_orders o WHERE o.table_id=v.table_id AND o.visit_id<>v.visit_id AND o.state<>'cancelled' AND NOT EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=o.visit_id AND b.state IN ('cash_received','momo_received'))) THEN RAISE EXCEPTION 'Previous table bill unresolved'; END IF;
 -- Lock all requested products in deterministic order before validating quotes.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(_items) i WHERE jsonb_typeof(i->'product_id') IS DISTINCT FROM 'string') THEN RAISE EXCEPTION 'Invalid item'; END IF;
 PERFORM 1 FROM public.products p WHERE p.id IN (SELECT (i->>'product_id')::uuid FROM jsonb_array_elements(_items) i) AND p.seller_id=v.seller_id ORDER BY p.id FOR UPDATE;
 IF (SELECT count(*) FROM public.dine_in_live_orders WHERE visit_id=v.visit_id)>=10 THEN RAISE EXCEPTION 'Visit ticket limit'; END IF;
 FOR line IN SELECT value FROM jsonb_array_elements(_items) LOOP
  IF jsonb_typeof(line)<>'object' OR jsonb_typeof(line->'product_id') IS DISTINCT FROM 'string'
  OR jsonb_typeof(line->'qty') IS DISTINCT FROM 'number' OR jsonb_typeof(line->'unit_price') IS DISTINCT FROM 'number'
  OR jsonb_typeof(line->'choice_ids') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid item'; END IF;
  IF jsonb_array_length(line->'choice_ids')>100 OR (line->>'qty') !~ '^[1-9][0-9]?$' THEN RAISE EXCEPTION 'Invalid quantity or choices'; END IF;
  pid:=(line->>'product_id')::uuid; qty:=(line->>'qty')::int; expected:=(line->>'unit_price')::numeric;
  IF qty>10 OR expected<=0 OR expected>1000 OR expected<>round(expected,2) THEN RAISE EXCEPTION 'Invalid quantity or price'; END IF;
  total_units:=total_units+qty;
  IF total_units>30 THEN RAISE EXCEPTION 'Ticket quantity limit'; END IF;
  SELECT COALESCE(array_agg(x::uuid),'{}'::uuid[]) INTO choices FROM jsonb_array_elements_text(line->'choice_ids') a(x);
  IF NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=pid AND p.seller_id=v.seller_id AND p.product_type='food' AND p.approval_status='approved') THEN RAISE EXCEPTION 'Meal unavailable'; END IF;
  q:=public.dine_in_category_quote(v.table_id,pid,choices);
  IF q->>'seller_id' IS DISTINCT FROM v.seller_id::text OR q->>'product_id' IS DISTINCT FROM pid::text
  OR q->>'currency' IS DISTINCT FROM 'GHS' OR (q->>'success') IS DISTINCT FROM 'true'
  OR (q->>'unit_price')::numeric IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Meal price changed; review cart'; END IF;
  IF (q->>'available_stock')::int < qty THEN RAISE EXCEPTION 'Meal stock unavailable'; END IF;
  subtotal:=subtotal+qty*expected;
  snapshot:=snapshot||jsonb_build_array(jsonb_build_object('product_id',pid,'name',q->>'product_name','qty',qty,'unit_price',expected,'options',q->'selected_options'));
 END LOOP;
 -- Aggregate different customizations of the same product. All matched rows remain locked.
 IF EXISTS(SELECT 1 FROM (SELECT (x->>'product_id')::uuid AS id,sum((x->>'qty')::int) AS qty
 FROM jsonb_array_elements(snapshot) e(x) GROUP BY 1) r LEFT JOIN public.products p ON p.id=r.id
 WHERE p.id IS NULL OR p.stock<r.qty) THEN RAISE EXCEPTION 'Meal stock unavailable'; END IF;
 IF subtotal<=0 OR subtotal>1000 OR subtotal+COALESCE((SELECT sum(k.total) FROM public.dine_in_live_orders k WHERE k.visit_id=v.visit_id AND k.state<>'cancelled'),0)>1000 THEN RAISE EXCEPTION 'Pilot amount limit'; END IF;
 INSERT INTO public.dine_in_live_orders(visit_id,table_id,seller_id,table_label,request_id,requested_items,items,total,dining_category)
 VALUES(v.visit_id,v.table_id,v.seller_id,v.table_label,_request_id,_items,snapshot,subtotal,public.dine_in_category_label(v.table_id)) RETURNING id INTO result;
 FOR reserved IN SELECT (x->>'product_id')::uuid AS product_id,sum((x->>'qty')::int)::int AS quantity FROM jsonb_array_elements(snapshot) e(x) GROUP BY 1 ORDER BY 1 LOOP
  UPDATE public.products SET stock=stock-reserved.quantity WHERE id=reserved.product_id AND seller_id=v.seller_id AND stock>=reserved.quantity;
  IF NOT FOUND THEN RAISE EXCEPTION 'Meal stock unavailable'; END IF;
  INSERT INTO public.dine_in_live_reservations(order_id,product_id,quantity) VALUES(result,reserved.product_id,reserved.quantity);
 END LOOP;
 INSERT INTO public.dine_in_live_events(order_id,state,actor) VALUES(result,'received',NULL);
 RETURN result;
END $$;


CREATE OR REPLACE FUNCTION public.dine_in_live_guard_invite()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.invite_hash IS NOT NULL AND NEW.guest_hash IS NULL AND EXISTS(
 SELECT 1 FROM public.dine_in_live_orders o WHERE o.table_id=NEW.table_id AND o.state<>'cancelled'
 AND NOT EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=o.visit_id AND b.state IN ('cash_received','momo_received')))
 THEN RAISE EXCEPTION 'Previous table bill unresolved'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_live_owner_cash_received(_visit uuid,_amount numeric)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b public.dine_in_live_bills%ROWTYPE;
BEGIN
 SELECT * INTO b FROM public.dine_in_live_bills WHERE visit_id=_visit AND seller_id=auth.uid() FOR UPDATE;
 IF NOT FOUND OR _amount IS DISTINCT FROM b.amount THEN RAISE EXCEPTION 'Bill or amount unavailable'; END IF;
 IF b.state='cash_received' THEN RETURN true; END IF;
 IF b.state<>'requested' THEN RAISE EXCEPTION 'Bill already settled'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_momo_intents WHERE visit_id=b.visit_id AND state<>'failed') THEN RAISE EXCEPTION 'Resolve Mobile Money payment first'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=b.seller_id AND cash_enabled) THEN RAISE EXCEPTION 'Cash checkout disabled'; END IF;
 UPDATE public.dine_in_live_bills SET state='cash_received',received_at=clock_timestamp(),received_by=auth.uid() WHERE visit_id=b.visit_id;
 RETURN true;
END $$;

-- Read-only quote, not an intent or collection. Fee configuration stays unset until
-- actual provider pricing is confirmed; no guessed charge or automatic markup.
CREATE OR REPLACE FUNCTION public.dine_in_momo_quote(_token uuid,_slug text,_secret uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record; DECLARE b public.dine_in_live_bills%ROWTYPE; DECLARE c public.dine_in_live_config%ROWTYPE; DECLARE fee numeric;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO b FROM public.dine_in_live_bills WHERE visit_id=v.visit_id AND seller_id=v.seller_id AND state='requested';
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO c FROM public.dine_in_live_config WHERE seller_id=v.seller_id AND ordering_enabled AND momo_enabled;
 IF NOT FOUND OR c.momo_fee_percent IS NULL OR c.momo_fee_fixed IS NULL OR NOT public.dine_in_live_enabled(v.seller_id) OR NOT public.restaurant_assignment_feature(v.seller_id,'momo') THEN RETURN NULL; END IF;
 fee:=round(b.amount*c.momo_fee_percent/100+c.momo_fee_fixed,2);
 RETURN jsonb_build_object('menu_total',b.amount,'provider_fee',fee,'total_to_pay',b.amount+fee,'currency','GHS');
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_momo_prepare(_token uuid,_slug text,_secret uuid,_expected_fee numeric,_expected_total numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record; DECLARE b public.dine_in_live_bills%ROWTYPE; DECLARE i public.dine_in_momo_intents%ROWTYPE; DECLARE c public.dine_in_live_config%ROWTYPE; DECLARE fee numeric;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RAISE EXCEPTION 'Check in again'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=v.seller_id FOR UPDATE;
 PERFORM 1 FROM public.dine_in_tables WHERE id=v.table_id FOR UPDATE;
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RAISE EXCEPTION 'Check in again'; END IF;
 SELECT * INTO b FROM public.dine_in_live_bills WHERE visit_id=v.visit_id AND seller_id=v.seller_id FOR UPDATE;
 IF NOT FOUND OR b.state<>'requested' THEN RAISE EXCEPTION 'Open bill unavailable'; END IF;
 SELECT * INTO i FROM public.dine_in_momo_intents WHERE visit_id=b.visit_id;
 IF FOUND THEN
  IF _expected_fee IS DISTINCT FROM i.customer_fee OR _expected_total IS DISTINCT FROM i.collection_amount THEN RAISE EXCEPTION 'Review payment amount'; END IF;
  RETURN to_jsonb(i);
 END IF;
 SELECT * INTO c FROM public.dine_in_live_config WHERE seller_id=v.seller_id AND momo_enabled AND ordering_enabled FOR UPDATE;
 IF NOT FOUND OR c.momo_fee_percent IS NULL OR c.momo_fee_fixed IS NULL OR NOT public.dine_in_live_enabled(v.seller_id)
 OR NOT public.restaurant_assignment_feature(v.seller_id,'momo') THEN RAISE EXCEPTION 'Restaurant Mobile Money disabled or fee unset'; END IF;
 fee:=round(b.amount*c.momo_fee_percent/100+c.momo_fee_fixed,2);
 IF _expected_fee IS DISTINCT FROM fee OR _expected_total IS DISTINCT FROM b.amount+fee THEN RAISE EXCEPTION 'Review payment amount'; END IF;
 INSERT INTO public.dine_in_momo_intents(reference,visit_id,seller_id,bill_amount,customer_fee,collection_amount)
 VALUES('KVD-'||replace(gen_random_uuid()::text,'-',''),b.visit_id,b.seller_id,b.amount,fee,b.amount+fee) RETURNING * INTO i;
 INSERT INTO public.dine_in_momo_events(reference,event) VALUES(i.reference,'prepared');
 RETURN to_jsonb(i);
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_momo_claim(_reference text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE i public.dine_in_momo_intents%ROWTYPE; DECLARE b public.dine_in_live_bills%ROWTYPE;
BEGIN
 SELECT * INTO i FROM public.dine_in_momo_intents WHERE reference=_reference;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO b FROM public.dine_in_live_bills WHERE visit_id=i.visit_id FOR UPDATE;
 SELECT * INTO i FROM public.dine_in_momo_intents WHERE reference=_reference FOR UPDATE;
 PERFORM 1 FROM public.dine_in_live_config WHERE seller_id=i.seller_id AND momo_enabled AND ordering_enabled FOR UPDATE;
 IF NOT FOUND OR i.state<>'prepared' OR b.state<>'requested' OR NOT public.dine_in_live_enabled(i.seller_id) OR NOT public.restaurant_assignment_feature(i.seller_id,'momo') THEN RETURN false; END IF;
 UPDATE public.dine_in_momo_intents SET state='claimed',claimed_at=clock_timestamp() WHERE reference=i.reference;
 INSERT INTO public.dine_in_momo_events(reference,event) VALUES(i.reference,'claimed');
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_momo_intent_for_service(_reference text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT to_jsonb(i) FROM public.dine_in_momo_intents i WHERE reference=_reference;
$$;
-- Trusted service only: accepts exact independently verified provider data.
-- Unknown, missing and mismatched responses never release the cash guard.
CREATE OR REPLACE FUNCTION public.dine_in_momo_record_verified(_reference text,_observed_reference text,_amount numeric,_currency text,_account_matches boolean,_status integer,_transaction_id text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE i public.dine_in_momo_intents%ROWTYPE; DECLARE b public.dine_in_live_bills%ROWTYPE;
BEGIN
 SELECT * INTO i FROM public.dine_in_momo_intents WHERE reference=_reference;
 IF NOT FOUND THEN RETURN 'unknown'; END IF;
 SELECT * INTO b FROM public.dine_in_live_bills WHERE visit_id=i.visit_id FOR UPDATE;
 SELECT * INTO i FROM public.dine_in_momo_intents WHERE reference=_reference FOR UPDATE;
 IF _observed_reference IS DISTINCT FROM i.reference OR _amount IS DISTINCT FROM i.collection_amount OR _currency IS DISTINCT FROM 'GHS' OR _account_matches IS DISTINCT FROM true OR _status IS NULL OR _status NOT IN (1,2) THEN RETURN 'unresolved'; END IF;
 IF i.state='prepared' THEN RETURN 'unresolved'; END IF;
 IF _transaction_id IS NULL OR char_length(btrim(_transaction_id)) NOT BETWEEN 3 AND 200 OR _transaction_id ~ '[[:cntrl:]]' THEN RETURN 'unresolved'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_momo_intents x WHERE x.provider_transaction_id=_transaction_id AND x.reference<>i.reference) THEN RETURN 'unresolved'; END IF;
 IF i.state='paid' THEN
  IF _status=1 AND i.provider_transaction_id IS NOT DISTINCT FROM _transaction_id THEN RETURN 'already_paid'; END IF;
  RETURN 'unresolved';
 END IF;
 IF i.state='review' THEN RETURN 'review'; END IF;
 IF _status=2 THEN
  IF i.state='failed' THEN IF i.provider_transaction_id IS NOT DISTINCT FROM _transaction_id THEN RETURN 'already_failed'; ELSE RETURN 'unresolved'; END IF; END IF;
  UPDATE public.dine_in_momo_intents SET state='failed',provider_transaction_id=_transaction_id,resolved_at=clock_timestamp() WHERE reference=i.reference;
  INSERT INTO public.dine_in_momo_events(reference,event) VALUES(i.reference,'verified_failed');
  RETURN 'failed';
 END IF;
 -- A late success after a definitive failed result requires manual review, even if cash was not yet received.
 IF i.state='failed' OR b.state<>'requested' THEN
  UPDATE public.dine_in_momo_intents SET state='review',provider_transaction_id=_transaction_id,resolved_at=clock_timestamp() WHERE reference=i.reference;
  INSERT INTO public.dine_in_momo_events(reference,event) VALUES(i.reference,'late_payment_review');
  RETURN 'review';
 END IF;
 UPDATE public.dine_in_momo_intents SET state='paid',provider_transaction_id=_transaction_id,resolved_at=clock_timestamp() WHERE reference=i.reference;
 UPDATE public.dine_in_live_bills SET state='momo_received',received_at=clock_timestamp(),received_by=NULL WHERE visit_id=b.visit_id;
 INSERT INTO public.dine_in_momo_events(reference,event) VALUES(i.reference,'verified_paid');
 RETURN 'paid';
END $$;
REVOKE ALL ON FUNCTION public.dine_in_momo_quote(uuid,text,uuid),public.dine_in_momo_prepare(uuid,text,uuid,numeric,numeric),public.dine_in_momo_claim(text),public.dine_in_momo_intent_for_service(text),public.dine_in_momo_record_verified(text,text,numeric,text,boolean,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_momo_intent_for_service(text),public.dine_in_momo_record_verified(text,text,numeric,text,boolean,integer,text) TO service_role;
-- Preparation and claim remain private; no collection route is enabled.
COMMIT;
SELECT (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.dine_in_momo_intents'::regclass,'public.dine_in_momo_events'::regclass)) AS rls_enabled,
 NOT has_table_privilege('authenticated','public.dine_in_momo_intents','INSERT') AND NOT has_table_privilege('authenticated','public.dine_in_momo_events','SELECT') AS ledgers_private,
 NOT has_function_privilege('anon','public.dine_in_momo_prepare(uuid,text,uuid,numeric,numeric)','EXECUTE') AND NOT has_function_privilege('authenticated','public.dine_in_momo_claim(text)','EXECUTE') AND NOT has_function_privilege('service_role','public.dine_in_momo_claim(text)','EXECUTE') AS collections_disabled,
 NOT has_function_privilege('authenticated','public.dine_in_momo_record_verified(text,text,numeric,text,boolean,integer,text)','EXECUTE') AS customer_verification_blocked,
 has_function_privilege('service_role','public.dine_in_momo_record_verified(text,text,numeric,text,boolean,integer,text)','EXECUTE') AS trusted_reconciliation_enabled,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE momo_enabled OR ordering_enabled OR cash_enabled) AS live_disabled,
 NOT EXISTS(SELECT 1 FROM public.dine_in_momo_intents) AS no_payment_intents;
