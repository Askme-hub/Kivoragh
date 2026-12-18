-- Phase 4A: separate live dining order and cash bill foundation, DISABLED.
-- No marketplace orders, commissions, MoMo collections, SMS, payouts or automatic charges.
BEGIN;
CREATE TABLE IF NOT EXISTS public.dine_in_live_config(
 seller_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 ordering_enabled boolean NOT NULL DEFAULT false,
 cash_enabled boolean NOT NULL DEFAULT false,
 CHECK(NOT ordering_enabled OR cash_enabled)
);
CREATE TABLE IF NOT EXISTS public.dine_in_live_orders(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 visit_id uuid NOT NULL, table_id uuid NOT NULL, seller_id uuid NOT NULL REFERENCES auth.users(id),
 table_label text NOT NULL, dining_category text NOT NULL, request_id uuid NOT NULL,
 requested_items jsonb NOT NULL CHECK(jsonb_typeof(requested_items)='array'),
 items jsonb NOT NULL CHECK(jsonb_typeof(items)='array'),
 total numeric(12,2) NOT NULL CHECK(total>0 AND total<=1000),
 state text NOT NULL DEFAULT 'received' CHECK(state IN ('received','accepted','preparing','ready','served','cancelled')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(visit_id,request_id)
);
CREATE INDEX IF NOT EXISTS dine_in_live_order_table ON public.dine_in_live_orders(table_id,visit_id);
CREATE INDEX IF NOT EXISTS dine_in_live_order_seller ON public.dine_in_live_orders(seller_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public.dine_in_live_reservations(
 order_id uuid NOT NULL REFERENCES public.dine_in_live_orders(id),
 product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 30),
 PRIMARY KEY(order_id,product_id)
);
CREATE TABLE IF NOT EXISTS public.dine_in_live_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid NOT NULL REFERENCES public.dine_in_live_orders(id),
 state text NOT NULL,actor uuid,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS public.dine_in_live_bills(
 visit_id uuid PRIMARY KEY,seller_id uuid NOT NULL REFERENCES auth.users(id),table_id uuid NOT NULL,table_label text NOT NULL,
 order_ids uuid[] NOT NULL CHECK(cardinality(order_ids) BETWEEN 1 AND 10),
 amount numeric(12,2) NOT NULL CHECK(amount>0 AND amount<=1000),
 state text NOT NULL DEFAULT 'requested' CHECK(state IN ('requested','cash_received')),
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 received_at timestamptz,received_by uuid,
 CHECK((state='requested' AND received_at IS NULL AND received_by IS NULL) OR (state='cash_received' AND received_at IS NOT NULL AND received_by IS NOT NULL))
);
ALTER TABLE public.dine_in_live_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dine_in_live_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dine_in_live_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dine_in_live_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dine_in_live_bills ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dine_in_live_config,public.dine_in_live_orders,public.dine_in_live_reservations,public.dine_in_live_events,public.dine_in_live_bills FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.dine_in_live_enabled(_seller uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.dine_in_live_config c JOIN public.restaurant_plan_assignments a ON a.seller_id=c.seller_id
 JOIN public.seller_profiles s ON s.user_id=c.seller_id JOIN public.food_seller_settings f ON f.seller_id=c.seller_id
 WHERE c.seller_id=_seller AND c.ordering_enabled AND c.cash_enabled AND NOT a.revoked AND a.expires_at>now()
 AND a.features->>'guest_ordering'='true' AND a.features->>'kitchen'='true' AND s.status='approved' AND f.is_food_seller AND f.accepting_orders)
 AND NOT EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE seller_id=_seller AND enabled);
$$;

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
 IF EXISTS(SELECT 1 FROM public.dine_in_live_orders o WHERE o.table_id=v.table_id AND o.visit_id<>v.visit_id AND o.state<>'cancelled' AND NOT EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=o.visit_id AND b.state='cash_received')) THEN RAISE EXCEPTION 'Previous table bill unresolved'; END IF;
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

CREATE OR REPLACE FUNCTION public.dine_in_live_owner_advance(_id uuid,_next text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE o public.dine_in_live_orders%ROWTYPE; DECLARE r record;
BEGIN
 SELECT * INTO o FROM public.dine_in_live_orders WHERE id=_id AND seller_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=o.seller_id FOR UPDATE;
 SELECT * INTO o FROM public.dine_in_live_orders WHERE id=_id AND seller_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
 IF o.state=_next THEN RETURN true; END IF;
 IF NOT COALESCE((o.state='received' AND _next IN ('accepted','cancelled')) OR (o.state='accepted' AND _next IN ('preparing','cancelled')) OR (o.state='preparing' AND _next='ready') OR (o.state='ready' AND _next='served'),false) THEN RAISE EXCEPTION 'Invalid order transition'; END IF;
 IF _next='cancelled' THEN
  FOR r IN SELECT * FROM public.dine_in_live_reservations WHERE order_id=o.id ORDER BY product_id LOOP
   UPDATE public.products SET stock=stock+r.quantity WHERE id=r.product_id AND seller_id=o.seller_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Inventory needs manual review'; END IF;
  END LOOP;
 END IF;
 IF _next IN ('served','cancelled') THEN DELETE FROM public.dine_in_live_reservations WHERE order_id=o.id; END IF;
 UPDATE public.dine_in_live_orders SET state=_next WHERE id=o.id;
 INSERT INTO public.dine_in_live_events(order_id,state,actor) VALUES(o.id,_next,auth.uid());
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_live_request_cash_bill(_token uuid,_slug text,_secret uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record; DECLARE b public.dine_in_live_bills%ROWTYPE; DECLARE v_amount numeric; DECLARE ids uuid[];
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RAISE EXCEPTION 'Check in again'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=v.seller_id FOR UPDATE;
 PERFORM 1 FROM public.dine_in_tables WHERE id=v.table_id FOR UPDATE;
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RAISE EXCEPTION 'Check in again'; END IF;
 SELECT * INTO b FROM public.dine_in_live_bills WHERE visit_id=v.visit_id AND seller_id=v.seller_id;
 IF FOUND THEN RETURN to_jsonb(b)-'seller_id'-'received_by'; END IF;
 -- Existing served orders can request a bill even if new order access expired.
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=v.seller_id AND cash_enabled) THEN RAISE EXCEPTION 'Cash checkout disabled'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_live_orders WHERE visit_id=v.visit_id AND seller_id=v.seller_id AND state NOT IN ('served','cancelled')) THEN RAISE EXCEPTION 'Wait until orders are served or cancelled'; END IF;
 SELECT sum(o.total),array_agg(o.id ORDER BY o.id) INTO v_amount,ids FROM public.dine_in_live_orders o WHERE o.visit_id=v.visit_id AND o.seller_id=v.seller_id AND o.state='served';
 IF v_amount IS NULL OR v_amount<=0 THEN RAISE EXCEPTION 'No served orders'; END IF;
 INSERT INTO public.dine_in_live_bills(visit_id,seller_id,table_id,table_label,amount,order_ids)
 VALUES(v.visit_id,v.seller_id,v.table_id,v.table_label,v_amount,ids) RETURNING * INTO b;
 RETURN to_jsonb(b)-'seller_id'-'received_by';
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_live_owner_cash_received(_visit uuid,_amount numeric)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b public.dine_in_live_bills%ROWTYPE;
BEGIN
 SELECT * INTO b FROM public.dine_in_live_bills WHERE visit_id=_visit AND seller_id=auth.uid() FOR UPDATE;
 IF NOT FOUND OR _amount IS DISTINCT FROM b.amount THEN RAISE EXCEPTION 'Bill or amount unavailable'; END IF;
 IF b.state='cash_received' THEN RETURN true; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=b.seller_id AND cash_enabled) THEN RAISE EXCEPTION 'Cash checkout disabled'; END IF;
 UPDATE public.dine_in_live_bills SET state='cash_received',received_at=clock_timestamp(),received_by=auth.uid() WHERE visit_id=b.visit_id;
 RETURN true;
END $$;
-- No new guest invitation while any previous real visit remains unsettled. Revocation itself is never blocked.
CREATE OR REPLACE FUNCTION public.dine_in_live_guard_invite()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.invite_hash IS NOT NULL AND NEW.guest_hash IS NULL AND EXISTS(
 SELECT 1 FROM public.dine_in_live_orders o WHERE o.table_id=NEW.table_id AND o.state<>'cancelled'
 AND NOT EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=o.visit_id AND b.state='cash_received'))
 THEN RAISE EXCEPTION 'Previous table bill unresolved'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS dine_in_live_guard_invite ON public.dine_in_checkins;
-- Only invitation initialization/replacement, NOT failed-code attempt counters.
CREATE TRIGGER dine_in_live_guard_invite BEFORE INSERT OR UPDATE OF invite_hash ON public.dine_in_checkins FOR EACH ROW EXECUTE FUNCTION public.dine_in_live_guard_invite();

CREATE OR REPLACE FUNCTION public.dine_in_live_guest_status(_token uuid,_slug text,_secret uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('enabled',public.dine_in_live_enabled(v.seller_id),'momo_enabled',false,
 'orders',COALESCE((SELECT jsonb_agg(to_jsonb(o)-'requested_items'-'seller_id' ORDER BY o.created_at) FROM public.dine_in_live_orders o WHERE o.visit_id=v.visit_id AND o.seller_id=v.seller_id),'[]'::jsonb),
 'bill',(SELECT to_jsonb(b)-'seller_id'-'received_by' FROM public.dine_in_live_bills b WHERE b.visit_id=v.visit_id AND b.seller_id=v.seller_id));
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_live_owner_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('enabled',public.dine_in_live_enabled(auth.uid()),'momo_enabled',false,
 'orders',COALESCE((SELECT jsonb_agg(to_jsonb(o)-'requested_items' ORDER BY o.created_at DESC) FROM (SELECT * FROM public.dine_in_live_orders WHERE seller_id=auth.uid() ORDER BY created_at DESC LIMIT 100) o),'[]'::jsonb),
 'bills',COALESCE((SELECT jsonb_agg(to_jsonb(b) ORDER BY b.requested_at DESC) FROM (SELECT * FROM public.dine_in_live_bills WHERE seller_id=auth.uid() ORDER BY requested_at DESC LIMIT 100) b),'[]'::jsonb));
$$;
REVOKE ALL ON FUNCTION public.dine_in_live_enabled(uuid),public.dine_in_submit_live_order(uuid,text,uuid,uuid,jsonb),public.dine_in_live_owner_advance(uuid,text),public.dine_in_live_request_cash_bill(uuid,text,uuid),public.dine_in_live_owner_cash_received(uuid,numeric),public.dine_in_live_guard_invite(),public.dine_in_live_guest_status(uuid,text,uuid),public.dine_in_live_owner_status() FROM PUBLIC,anon,authenticated,service_role;
-- Writes remain private while live UI, provider settlement, cross-channel stock and reconciliation are unfinished.
-- Owner SQL tests grant temporary access within their rollback transaction only.
GRANT EXECUTE ON FUNCTION public.dine_in_live_guest_status(uuid,text,uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dine_in_live_owner_status() TO authenticated;
COMMIT;
SELECT (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.dine_in_live_config'::regclass,'public.dine_in_live_orders'::regclass,'public.dine_in_live_reservations'::regclass,'public.dine_in_live_events'::regclass,'public.dine_in_live_bills'::regclass)) AS rls_enabled,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled) AS live_disabled,
 NOT has_table_privilege('authenticated','public.dine_in_live_orders','INSERT') AND NOT has_table_privilege('anon','public.dine_in_live_orders','INSERT') AS direct_writes_blocked,
 NOT has_function_privilege('anon','public.dine_in_submit_live_order(uuid,text,uuid,uuid,jsonb)','EXECUTE') AND NOT has_function_privilege('authenticated','public.dine_in_live_owner_cash_received(uuid,numeric)','EXECUTE') AS live_writes_private,
 NOT has_table_privilege('authenticated','public.dine_in_live_reservations','SELECT') AND NOT has_table_privilege('authenticated','public.dine_in_live_bills','SELECT') AS ledgers_private,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_orders) AS no_live_orders,
 NOT EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) AS kitchen_pilot_disabled;
