-- Phase 3A: opt-in, test-only kitchen tickets. NOT marketplace orders, stock reservations,
-- receipts, commissions, payments or SMS. No production serving from these tickets.
BEGIN;
ALTER TABLE public.dine_in_checkins ADD COLUMN IF NOT EXISTS visit_id uuid NOT NULL DEFAULT gen_random_uuid();

CREATE OR REPLACE FUNCTION public.dine_in_reset_visit_id()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.invite_hash IS NOT NULL AND NEW.guest_hash IS NULL AND NEW.attempts=0 THEN
  NEW.visit_id:=gen_random_uuid();
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS dine_in_reset_visit_id ON public.dine_in_checkins;
CREATE TRIGGER dine_in_reset_visit_id BEFORE UPDATE ON public.dine_in_checkins
 FOR EACH ROW EXECUTE FUNCTION public.dine_in_reset_visit_id();

-- Empty by default. Owner SQL only, not seller/admin browser or guest.
CREATE TABLE IF NOT EXISTS public.dine_in_kitchen_pilot(
 seller_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS public.dine_in_kitchen_tickets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 visit_id uuid NOT NULL,
 table_id uuid NOT NULL,
 seller_id uuid NOT NULL,
 table_label text NOT NULL,
 request_id uuid NOT NULL,
 requested_items jsonb NOT NULL CHECK(jsonb_typeof(requested_items)='array'),
 items jsonb NOT NULL CHECK(jsonb_typeof(items)='array'),
 total numeric(12,2) NOT NULL CHECK(total>0 AND total<=1000),
 state text NOT NULL DEFAULT 'received' CHECK(state IN ('received','accepted','preparing','ready','served','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(visit_id,request_id)
);
CREATE INDEX IF NOT EXISTS dine_in_kitchen_seller_idx ON public.dine_in_kitchen_tickets(seller_id,created_at DESC);
CREATE INDEX IF NOT EXISTS dine_in_kitchen_visit_idx ON public.dine_in_kitchen_tickets(visit_id,created_at);
CREATE TABLE IF NOT EXISTS public.dine_in_kitchen_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ticket_id uuid NOT NULL REFERENCES public.dine_in_kitchen_tickets(id),
 actor uuid NOT NULL,
 state text NOT NULL CHECK(state IN ('accepted','preparing','ready','served','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.dine_in_kitchen_pilot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dine_in_kitchen_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dine_in_kitchen_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dine_in_kitchen_pilot,public.dine_in_kitchen_tickets,public.dine_in_kitchen_events FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.dine_in_kitchen_enabled(_seller uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot k JOIN public.seller_profiles s ON s.user_id=k.seller_id
 JOIN public.food_seller_settings f ON f.seller_id=k.seller_id
 WHERE k.seller_id=_seller AND k.enabled AND s.status='approved' AND f.is_food_seller AND f.accepting_orders);
$$;
CREATE OR REPLACE FUNCTION public.dine_in_kitchen_guest(_token uuid,_slug text,_secret uuid)
RETURNS TABLE(visit_id uuid,table_id uuid,seller_id uuid,table_label text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT c.visit_id,t.id,t.seller_id,t.label FROM public.dine_in_checkins c
 JOIN public.dine_in_tables t ON t.id=c.table_id
 JOIN public.seller_profiles s ON s.user_id=t.seller_id
 WHERE t.qr_token=_token AND c.qr_token=_token AND s.slug=_slug
 AND c.guest_hash=sha256(convert_to(_secret::text,'UTF8')) AND c.session_expires>now()
 AND public.dine_in_checkin_available(t.id,_token);
$$;
CREATE OR REPLACE FUNCTION public.dine_in_guest_kitchen_state(_token uuid,_slug text,_secret uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('visit_id',v.visit_id,'enabled',public.dine_in_kitchen_enabled(v.seller_id),
 'tickets',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',k.id,'request_id',k.request_id,'state',k.state,'items',k.items,'total',k.total,'created_at',k.created_at) ORDER BY k.created_at)
 FROM public.dine_in_kitchen_tickets k WHERE k.visit_id=v.visit_id),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_guest_meal_options(_token uuid,_slug text,_secret uuid,_product uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND OR NOT public.dine_in_kitchen_enabled(v.seller_id) OR NOT EXISTS(
 SELECT 1 FROM public.products p WHERE p.id=_product AND p.seller_id=v.seller_id AND p.product_type='food' AND p.approval_status='approved' AND p.stock>0)
 THEN RAISE EXCEPTION 'Meal unavailable'; END IF;
 RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'min_choices',g.min_choices,'max_choices',g.max_choices,
 'choices',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'price_adjustment',c.price_adjustment) ORDER BY c.sort_order,c.id)
 FROM public.food_option_choices c WHERE c.group_id=g.id AND c.is_active),'[]'::jsonb)) ORDER BY g.sort_order,g.id)
 FROM public.food_option_groups g WHERE g.product_id=_product AND g.is_active),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_guest_meal_quote(_token uuid,_slug text,_secret uuid,_product uuid,_choices uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND OR NOT public.dine_in_kitchen_enabled(v.seller_id) OR NOT EXISTS(
 SELECT 1 FROM public.products p WHERE p.id=_product AND p.seller_id=v.seller_id AND p.product_type='food' AND p.approval_status='approved' AND p.stock>0)
 THEN RAISE EXCEPTION 'Meal unavailable'; END IF;
 RETURN public.quote_food_customization(_product,_choices);
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_submit_kitchen_ticket(_token uuid,_slug text,_secret uuid,_request_id uuid,_items jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record; DECLARE existing public.dine_in_kitchen_tickets%ROWTYPE;
DECLARE line jsonb; DECLARE pid uuid; DECLARE choices uuid[]; DECLARE qty int; DECLARE q jsonb;
DECLARE expected numeric; DECLARE subtotal numeric:=0; DECLARE result uuid;
DECLARE snapshot jsonb:='[]'::jsonb; DECLARE total_units int:=0;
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
 SELECT * INTO existing FROM public.dine_in_kitchen_tickets WHERE visit_id=v.visit_id AND request_id=_request_id;
 IF FOUND THEN
  IF existing.requested_items IS DISTINCT FROM _items THEN RAISE EXCEPTION 'Request already used'; END IF;
  RETURN existing.id;
 END IF;
 -- Lock the pilot row to prevent enable/disable racing a new ticket.
 PERFORM 1 FROM public.dine_in_kitchen_pilot WHERE seller_id=v.seller_id AND enabled FOR UPDATE;
 IF NOT FOUND OR NOT public.dine_in_kitchen_enabled(v.seller_id) THEN RAISE EXCEPTION 'Kitchen pilot disabled'; END IF;
 IF (SELECT count(*) FROM public.dine_in_kitchen_tickets WHERE visit_id=v.visit_id)>=10 THEN RAISE EXCEPTION 'Visit ticket limit'; END IF;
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
  q:=public.quote_food_customization(pid,choices);
  IF q->>'seller_id' IS DISTINCT FROM v.seller_id::text OR q->>'product_id' IS DISTINCT FROM pid::text
  OR q->>'currency' IS DISTINCT FROM 'GHS' OR (q->>'success') IS DISTINCT FROM 'true'
  OR (q->>'unit_price')::numeric IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Meal price changed; review cart'; END IF;
  IF (q->>'available_stock')::int < qty THEN RAISE EXCEPTION 'Meal stock unavailable'; END IF;
  subtotal:=subtotal+qty*expected;
  snapshot:=snapshot||jsonb_build_array(jsonb_build_object('product_id',pid,'name',q->>'product_name','qty',qty,'unit_price',expected,'options',q->'selected_options'));
 END LOOP;
 -- Aggregate different customizations of the same product. This is a stock
 -- availability check only, not a stock reservation or inventory deduction.
 IF EXISTS(SELECT 1 FROM (SELECT (x->>'product_id')::uuid AS id,sum((x->>'qty')::int) AS qty
 FROM jsonb_array_elements(snapshot) e(x) GROUP BY 1) r LEFT JOIN public.products p ON p.id=r.id
 WHERE p.id IS NULL OR p.stock<r.qty) THEN RAISE EXCEPTION 'Meal stock unavailable'; END IF;
 IF subtotal<=0 OR subtotal>1000 OR subtotal+COALESCE((SELECT sum(k.total) FROM public.dine_in_kitchen_tickets k WHERE k.visit_id=v.visit_id AND k.state<>'cancelled'),0)>1000 THEN RAISE EXCEPTION 'Pilot amount limit'; END IF;
 INSERT INTO public.dine_in_kitchen_tickets(visit_id,table_id,seller_id,table_label,request_id,requested_items,items,total)
 VALUES(v.visit_id,v.table_id,v.seller_id,v.table_label,_request_id,_items,snapshot,subtotal) RETURNING id INTO result;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_owner_kitchen()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('enabled',public.dine_in_kitchen_enabled(auth.uid()),
 'tickets',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',k.id,'table_label',k.table_label,'state',k.state,'items',k.items,'total',k.total,'created_at',k.created_at) ORDER BY k.created_at DESC)
 FROM (SELECT * FROM public.dine_in_kitchen_tickets WHERE seller_id=auth.uid() ORDER BY created_at DESC LIMIT 100) k),'[]'::jsonb));
$$;

CREATE OR REPLACE FUNCTION public.dine_in_owner_advance_ticket(_id uuid,_next text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE k public.dine_in_kitchen_tickets%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR _next IS NULL THEN RAISE EXCEPTION 'Not available'; END IF;
 PERFORM 1 FROM public.dine_in_kitchen_pilot WHERE seller_id=auth.uid() AND enabled FOR UPDATE;
 IF NOT FOUND OR NOT public.dine_in_kitchen_enabled(auth.uid()) THEN RAISE EXCEPTION 'Kitchen pilot disabled'; END IF;
 SELECT * INTO k FROM public.dine_in_kitchen_tickets WHERE id=_id AND seller_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Not available'; END IF;
 IF k.state=_next THEN RETURN true; END IF;
 IF NOT ((k.state='received' AND _next IN ('accepted','cancelled')) OR
 (k.state='accepted' AND _next IN ('preparing','cancelled')) OR
 (k.state='preparing' AND _next='ready') OR (k.state='ready' AND _next='served')) THEN RAISE EXCEPTION 'Invalid ticket transition'; END IF;
 UPDATE public.dine_in_kitchen_tickets SET state=_next,updated_at=now() WHERE id=k.id;
 INSERT INTO public.dine_in_kitchen_events(ticket_id,actor,state) VALUES(k.id,auth.uid(),_next);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.dine_in_reset_visit_id(),public.dine_in_kitchen_enabled(uuid),public.dine_in_kitchen_guest(uuid,text,uuid),public.dine_in_guest_kitchen_state(uuid,text,uuid),public.dine_in_guest_meal_options(uuid,text,uuid,uuid),public.dine_in_guest_meal_quote(uuid,text,uuid,uuid,uuid[]),public.dine_in_submit_kitchen_ticket(uuid,text,uuid,uuid,jsonb),public.dine_in_owner_kitchen(),public.dine_in_owner_advance_ticket(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_guest_kitchen_state(uuid,text,uuid),public.dine_in_guest_meal_options(uuid,text,uuid,uuid),public.dine_in_guest_meal_quote(uuid,text,uuid,uuid,uuid[]),public.dine_in_submit_kitchen_ticket(uuid,text,uuid,uuid,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dine_in_owner_kitchen(),public.dine_in_owner_advance_ticket(uuid,text) TO authenticated;
COMMIT;
SELECT NOT EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) AS pilot_disabled,
 (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.dine_in_kitchen_pilot'::regclass,'public.dine_in_kitchen_tickets'::regclass,'public.dine_in_kitchen_events'::regclass)) AS rls_enabled,
 NOT has_table_privilege('authenticated','public.dine_in_kitchen_pilot','UPDATE') AND NOT has_table_privilege('authenticated','public.dine_in_kitchen_pilot','INSERT') AS customer_config_blocked,
 NOT has_table_privilege('anon','public.dine_in_kitchen_tickets','SELECT') AND NOT has_table_privilege('authenticated','public.dine_in_kitchen_tickets','SELECT') AS tickets_private,
 NOT has_table_privilege('authenticated','public.dine_in_kitchen_tickets','INSERT') AND NOT has_table_privilege('anon','public.dine_in_kitchen_tickets','INSERT') AS direct_writes_blocked,
 NOT has_function_privilege('anon','public.dine_in_owner_advance_ticket(uuid,text)','EXECUTE') AS guest_staff_blocked,
 NOT has_function_privilege('authenticated','public.dine_in_kitchen_guest(uuid,text,uuid)','EXECUTE') AS helper_private;
