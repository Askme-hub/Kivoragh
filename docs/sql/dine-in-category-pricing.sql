-- Dining categories: seller-managed table pricing only. Requires phases 1, 2, 3A.
-- No live ordering, payment, subscription entitlements or delivery price changes.
BEGIN;
CREATE TABLE IF NOT EXISTS public.dine_in_price_categories(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 seller_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(char_length(btrim(name)) BETWEEN 1 AND 40 AND name !~ '[[:cntrl:]]' AND lower(btrim(name))<>'regular (base menu)'),
 adjustment_percent numeric(6,2) NOT NULL DEFAULT 0 CHECK(adjustment_percent BETWEEN -50 AND 200),
 UNIQUE(seller_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS dine_in_price_category_name ON public.dine_in_price_categories(seller_id,lower(btrim(name)));
ALTER TABLE public.dine_in_tables ADD COLUMN IF NOT EXISTS price_category_id uuid;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='dine_in_table_price_category_fkey' AND conrelid='public.dine_in_tables'::regclass) THEN
  ALTER TABLE public.dine_in_tables ADD CONSTRAINT dine_in_table_price_category_fkey
   FOREIGN KEY(seller_id,price_category_id) REFERENCES public.dine_in_price_categories(seller_id,id);
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.dine_in_price_overrides(
 category_id uuid NOT NULL,
 seller_id uuid NOT NULL,
 product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
 base_price numeric(12,2) NOT NULL CHECK(base_price>0 AND base_price<=1000000),
 PRIMARY KEY(category_id,product_id),
 FOREIGN KEY(seller_id,category_id) REFERENCES public.dine_in_price_categories(seller_id,id) ON DELETE CASCADE
);
ALTER TABLE public.dine_in_price_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dine_in_price_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dine_in_price_categories,public.dine_in_price_overrides FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.dine_in_kitchen_tickets ADD COLUMN IF NOT EXISTS dining_category text NOT NULL DEFAULT 'Regular (base menu)';

CREATE OR REPLACE FUNCTION public.dine_in_price_owner()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.seller_profiles s JOIN public.food_seller_settings f ON f.seller_id=s.user_id
 WHERE s.user_id=auth.uid() AND s.status='approved' AND f.is_food_seller);
$$;
CREATE OR REPLACE FUNCTION public.dine_in_category_owner_state()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT public.dine_in_price_owner() THEN RAISE EXCEPTION 'Approved food seller required'; END IF;
 RETURN jsonb_build_object('categories',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'adjustment_percent',c.adjustment_percent) ORDER BY c.name) FROM public.dine_in_price_categories c WHERE c.seller_id=auth.uid()),'[]'::jsonb),
 'assignments',COALESCE((SELECT jsonb_object_agg(t.id::text,t.price_category_id) FROM public.dine_in_tables t WHERE t.seller_id=auth.uid() AND t.price_category_id IS NOT NULL),'{}'::jsonb),
 'overrides',COALESCE((SELECT jsonb_agg(jsonb_build_object('category_id',o.category_id,'product_id',o.product_id,'base_price',o.base_price) ORDER BY o.category_id,o.product_id) FROM public.dine_in_price_overrides o WHERE o.seller_id=auth.uid()),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_save_price_category(_id uuid,_name text,_percent numeric)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid:=auth.uid(); DECLARE prior text; DECLARE result uuid;
BEGIN
 IF NOT public.dine_in_price_owner() OR _name IS NULL OR _percent IS NULL OR _percent<>round(_percent,2) OR _percent NOT BETWEEN -50 AND 200 THEN RAISE EXCEPTION 'Invalid category'; END IF;
 -- Same seller settings lock as ticket submission, table edits and check-in.
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=uid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Save dining services first'; END IF;
 IF _id IS NULL THEN
  IF (SELECT count(*) FROM public.dine_in_price_categories WHERE seller_id=uid)>=20 THEN RAISE EXCEPTION 'Category limit reached'; END IF;
  INSERT INTO public.dine_in_price_categories(seller_id,name,adjustment_percent) VALUES(uid,btrim(_name),_percent) RETURNING id INTO result;
 ELSE
  SELECT name INTO prior FROM public.dine_in_price_categories WHERE id=_id AND seller_id=uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Category unavailable'; END IF;
  UPDATE public.dine_in_price_categories SET name=btrim(_name),adjustment_percent=_percent WHERE id=_id AND seller_id=uid RETURNING id INTO result;
  IF prior IS DISTINCT FROM btrim(_name) THEN
   -- A card with a changed category name must be reprinted; rotate and revoke visit.
   UPDATE public.dine_in_tables SET qr_token=gen_random_uuid(),updated_at=now() WHERE seller_id=uid AND price_category_id=_id;
  END IF;
 END IF;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_remove_price_category(_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT public.dine_in_price_owner() THEN RAISE EXCEPTION 'Not available'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=auth.uid() FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.dine_in_tables WHERE seller_id=auth.uid() AND price_category_id=_id) THEN RAISE EXCEPTION 'Reassign tables first'; END IF;
 DELETE FROM public.dine_in_price_categories WHERE id=_id AND seller_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Not available'; END IF;
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_assign_price_category(_table uuid,_category uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t public.dine_in_tables%ROWTYPE;
BEGIN
 IF NOT public.dine_in_price_owner() THEN RAISE EXCEPTION 'Not available'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=auth.uid() FOR UPDATE;
 SELECT * INTO t FROM public.dine_in_tables WHERE id=_table AND seller_id=auth.uid() FOR UPDATE;
 IF NOT FOUND OR (_category IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.dine_in_price_categories WHERE id=_category AND seller_id=auth.uid())) THEN RAISE EXCEPTION 'Not available'; END IF;
 IF t.price_category_id IS DISTINCT FROM _category THEN
  -- Phase 2 QR rotation trigger ends the previous visit.
  UPDATE public.dine_in_tables SET price_category_id=_category,qr_token=gen_random_uuid(),updated_at=now() WHERE id=t.id;
 END IF;
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_save_price_override(_category uuid,_product uuid,_price numeric)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT public.dine_in_price_owner() THEN RAISE EXCEPTION 'Not available'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=auth.uid() FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_price_categories WHERE id=_category AND seller_id=auth.uid()) OR NOT EXISTS(
 SELECT 1 FROM public.products WHERE id=_product AND seller_id=auth.uid() AND product_type='food') THEN RAISE EXCEPTION 'Not available'; END IF;
 IF _price IS NULL THEN
  DELETE FROM public.dine_in_price_overrides WHERE category_id=_category AND product_id=_product AND seller_id=auth.uid();
 ELSE
  IF _price<=0 OR _price>1000000 OR _price<>round(_price,2) THEN RAISE EXCEPTION 'Invalid price'; END IF;
  INSERT INTO public.dine_in_price_overrides(category_id,seller_id,product_id,base_price) VALUES(_category,auth.uid(),_product,_price)
  ON CONFLICT(category_id,product_id) DO UPDATE SET base_price=excluded.base_price WHERE dine_in_price_overrides.seller_id=auth.uid();
 END IF;
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_category_label(_table uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT COALESCE(c.name,'Regular (base menu)') FROM public.dine_in_tables t LEFT JOIN public.dine_in_price_categories c ON c.id=t.price_category_id AND c.seller_id=t.seller_id WHERE t.id=_table;
$$;
CREATE OR REPLACE FUNCTION public.dine_in_category_base(_table uuid,_product uuid,_base numeric)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT COALESCE(o.base_price,round(_base*(1+COALESCE(c.adjustment_percent,0)/100),2))
 FROM public.dine_in_tables t
 JOIN public.products p ON p.id=_product AND p.seller_id=t.seller_id AND p.product_type='food'
 LEFT JOIN public.dine_in_price_categories c ON c.id=t.price_category_id AND c.seller_id=t.seller_id
 LEFT JOIN public.dine_in_price_overrides o ON o.category_id=c.id AND o.seller_id=t.seller_id AND o.product_id=p.id
 WHERE t.id=_table AND _base>0 AND _base<>'NaN'::numeric AND _base=round(_base,2);
$$;
-- Public menu prices bound to the exact QR and shop; arbitrary category ID is never accepted.
CREATE OR REPLACE FUNCTION public.dine_in_table_prices(_token uuid,_slug text,_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t public.dine_in_tables%ROWTYPE;
BEGIN
 IF _ids IS NULL OR cardinality(_ids)>100 OR array_position(_ids,NULL::uuid) IS NOT NULL THEN RAISE EXCEPTION 'Invalid menu request'; END IF;
 SELECT t0.* INTO t FROM public.dine_in_tables t0 JOIN public.seller_profiles s ON s.user_id=t0.seller_id WHERE t0.qr_token=_token AND s.slug=_slug;
 IF NOT FOUND OR NOT public.dine_in_checkin_available(t.id,_token) THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('category',public.dine_in_category_label(t.id),'prices',COALESCE((
 SELECT jsonb_object_agg(v.id::text,public.dine_in_category_base(t.id,v.id,v.price))
 FROM public.storefront_product_prices v WHERE v.id=ANY(_ids) AND v.seller_id=t.seller_id AND v.product_type='food'
 AND v.approval_status='approved' AND v.stock>0 AND v.price>0 AND v.price<>'NaN'::numeric AND v.price=round(v.price,2)),'{}'::jsonb));
END $$;
-- Authoritative meal quote. Category adjustment is applied to base price only;
-- extras keep the original seller-defined adjustments. Product overrides replace
-- the effective menu base (including any promotion) before extras.
CREATE OR REPLACE FUNCTION public.dine_in_category_quote(_table uuid,_product uuid,_choices uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE q jsonb; DECLARE b numeric; DECLARE total numeric;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_tables t JOIN public.products p ON p.seller_id=t.seller_id WHERE t.id=_table AND p.id=_product AND p.product_type='food') THEN RAISE EXCEPTION 'Meal unavailable'; END IF;
 q:=public.quote_food_customization(_product,_choices);
 b:=public.dine_in_category_base(_table,_product,(q->>'base_price')::numeric);
 total:=b+(q->>'option_adjustment')::numeric;
 IF b IS NULL OR total IS NULL OR total<=0 OR total>1000000000 OR total='NaN'::numeric OR total<>round(total,2) THEN RAISE EXCEPTION 'Invalid dining price'; END IF;
 RETURN q||jsonb_build_object('menu_base_price',(q->>'base_price')::numeric,'base_price',b,'unit_price',total,'dining_category',public.dine_in_category_label(_table));
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_guest_meal_quote(_token uuid,_slug text,_secret uuid,_product uuid,_choices uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $
DECLARE v record;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND OR NOT public.dine_in_kitchen_enabled(v.seller_id) OR NOT EXISTS(
 SELECT 1 FROM public.products p WHERE p.id=_product AND p.seller_id=v.seller_id AND p.product_type='food' AND p.approval_status='approved' AND p.stock>0)
 THEN RAISE EXCEPTION 'Meal unavailable'; END IF;
 RETURN public.dine_in_category_quote(v.table_id,_product,_choices);
END $;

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
  q:=public.dine_in_category_quote(v.table_id,pid,choices);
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
 INSERT INTO public.dine_in_kitchen_tickets(visit_id,table_id,seller_id,table_label,request_id,requested_items,items,total,dining_category)
 VALUES(v.visit_id,v.table_id,v.seller_id,v.table_label,_request_id,_items,snapshot,subtotal,public.dine_in_category_label(v.table_id)) RETURNING id INTO result;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_guest_kitchen_state(_token uuid,_slug text,_secret uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('visit_id',v.visit_id,'enabled',public.dine_in_kitchen_enabled(v.seller_id),
 'tickets',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',k.id,'request_id',k.request_id,'state',k.state,'dining_category',k.dining_category,'items',k.items,'total',k.total,'created_at',k.created_at) ORDER BY k.created_at)
 FROM public.dine_in_kitchen_tickets k WHERE k.visit_id=v.visit_id),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_owner_kitchen()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('enabled',public.dine_in_kitchen_enabled(auth.uid()),
 'tickets',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',k.id,'table_label',k.table_label,'state',k.state,'dining_category',k.dining_category,'items',k.items,'total',k.total,'created_at',k.created_at) ORDER BY k.created_at DESC)
 FROM (SELECT * FROM public.dine_in_kitchen_tickets WHERE seller_id=auth.uid() ORDER BY created_at DESC LIMIT 100) k),'[]'::jsonb));
$$;

REVOKE ALL ON FUNCTION public.dine_in_price_owner(),public.dine_in_category_owner_state(),public.dine_in_save_price_category(uuid,text,numeric),public.dine_in_remove_price_category(uuid),public.dine_in_assign_price_category(uuid,uuid),public.dine_in_save_price_override(uuid,uuid,numeric),public.dine_in_category_label(uuid),public.dine_in_category_base(uuid,uuid,numeric),public.dine_in_category_quote(uuid,uuid,uuid[]),public.dine_in_table_prices(uuid,text,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_category_owner_state(),public.dine_in_save_price_category(uuid,text,numeric),public.dine_in_remove_price_category(uuid),public.dine_in_assign_price_category(uuid,uuid),public.dine_in_save_price_override(uuid,uuid,numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dine_in_table_prices(uuid,text,uuid[]) TO anon,authenticated;
COMMIT;
SELECT (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.dine_in_price_categories'::regclass,'public.dine_in_price_overrides'::regclass)) AS rls_enabled,
 NOT has_table_privilege('anon','public.dine_in_price_categories','SELECT') AND NOT has_table_privilege('authenticated','public.dine_in_price_overrides','SELECT') AS settings_private,
 NOT has_table_privilege('authenticated','public.dine_in_price_categories','INSERT') AND NOT has_table_privilege('authenticated','public.dine_in_price_overrides','UPDATE') AS direct_writes_blocked,
 NOT has_function_privilege('anon','public.dine_in_assign_price_category(uuid,uuid)','EXECUTE') AND NOT has_function_privilege('anon','public.dine_in_save_price_override(uuid,uuid,numeric)','EXECUTE') AS anonymous_edits_blocked,
 NOT has_function_privilege('authenticated','public.dine_in_category_quote(uuid,uuid,uuid[])','EXECUTE') AS quote_helper_private,
 has_function_privilege('anon','public.dine_in_table_prices(uuid,text,uuid[])','EXECUTE') AS public_menu_prices_available,
 NOT EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) AS kitchen_pilot_disabled;
