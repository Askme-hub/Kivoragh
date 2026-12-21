-- Code-free table requests. Disabled by default; no Moolre or SMS calls.
BEGIN;
ALTER TABLE public.dine_in_live_config ADD COLUMN IF NOT EXISTS direct_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS public.dine_in_direct_requests(
 id uuid PRIMARY KEY, seller_id uuid NOT NULL REFERENCES auth.users(id), table_id uuid NOT NULL,
 qr_token uuid NOT NULL, guest_hash bytea NOT NULL, customer_name text, phone text,
 requested_items jsonb NOT NULL CHECK(jsonb_typeof(requested_items)='array'),
 items jsonb NOT NULL CHECK(jsonb_typeof(items)='array'),
 table_label text NOT NULL, dining_category text NOT NULL,
 total numeric(12,2) NOT NULL CHECK(total>0 AND total<=1000),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','declined','expired')),
 live_order_id uuid UNIQUE REFERENCES public.dine_in_live_orders(id), visit_id uuid UNIQUE,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((state='accepted')=(live_order_id IS NOT NULL AND visit_id IS NOT NULL)),
 CHECK(customer_name IS NULL OR char_length(customer_name) BETWEEN 2 AND 80),
 CHECK(phone IS NULL OR phone ~ '^233[0-9]{9}$')
);
ALTER TABLE public.dine_in_direct_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dine_in_direct_requests FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX IF NOT EXISTS dine_in_direct_seller_time ON public.dine_in_direct_requests(seller_id,created_at DESC);
CREATE INDEX IF NOT EXISTS dine_in_direct_time ON public.dine_in_direct_requests(created_at DESC);

CREATE OR REPLACE FUNCTION public.dine_in_direct_table(_token uuid,_slug text)
RETURNS TABLE(table_id uuid,seller_id uuid,table_label text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT t.id,t.seller_id,t.label FROM public.dine_in_tables t
 JOIN public.seller_profiles s ON s.user_id=t.seller_id
 JOIN public.dine_in_live_config c ON c.seller_id=t.seller_id
 WHERE t.qr_token=_token AND s.slug=_slug AND c.direct_enabled
 AND public.dine_in_checkin_available(t.id,_token) AND public.dine_in_live_enabled(t.seller_id);
$$;

CREATE OR REPLACE FUNCTION public.dine_in_direct_options(_token uuid,_slug text,_product uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t record;
BEGIN
 SELECT * INTO t FROM public.dine_in_direct_table(_token,_slug);
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=_product AND p.seller_id=t.seller_id AND p.product_type='food' AND p.approval_status='approved' AND p.stock>0) THEN RAISE EXCEPTION 'Meal unavailable'; END IF;
 RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'min_choices',g.min_choices,'max_choices',g.max_choices,
 'choices',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'price_adjustment',c.price_adjustment) ORDER BY c.sort_order,c.id)
 FROM public.food_option_choices c WHERE c.group_id=g.id AND c.is_active),'[]'::jsonb)) ORDER BY g.sort_order,g.id)
 FROM public.food_option_groups g WHERE g.product_id=_product AND g.is_active),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_direct_quote(_token uuid,_slug text,_product uuid,_choices uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t record;
BEGIN
 SELECT * INTO t FROM public.dine_in_direct_table(_token,_slug);
 IF NOT FOUND OR cardinality(_choices)>100 OR NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=_product AND p.seller_id=t.seller_id AND p.product_type='food' AND p.approval_status='approved' AND p.stock>0) THEN RAISE EXCEPTION 'Meal unavailable'; END IF;
 RETURN public.dine_in_category_quote(t.table_id,_product,_choices);
END $$;

-- PII is not needed after a declined/expired request or settled/cancelled order.
CREATE OR REPLACE FUNCTION public.dine_in_direct_cleanup()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE public.dine_in_direct_requests SET state='expired',customer_name=NULL,phone=NULL WHERE state='pending' AND created_at<now()-interval '10 minutes';
 UPDATE public.dine_in_direct_requests r SET customer_name=NULL,phone=NULL WHERE (r.customer_name IS NOT NULL OR r.phone IS NOT NULL) AND
 (r.created_at<now()-interval '24 hours' OR r.state IN ('declined','expired') OR EXISTS(SELECT 1 FROM public.dine_in_live_orders o WHERE o.id=r.live_order_id AND o.state='cancelled') OR EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=r.visit_id AND b.state IN ('cash_received','momo_received')));
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_direct_submit(_token uuid,_slug text,_id uuid,_secret uuid,_name text,_phone text,_items jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t record; DECLARE existing public.dine_in_direct_requests%ROWTYPE; DECLARE h bytea;
DECLARE line jsonb; DECLARE pid uuid; DECLARE choices uuid[]; DECLARE qty int; DECLARE expected numeric; DECLARE q jsonb;
DECLARE snapshot jsonb:='[]'::jsonb; DECLARE subtotal numeric:=0; DECLARE units int:=0;
BEGIN
 IF _id IS NULL OR _secret IS NULL OR _id='00000000-0000-0000-0000-000000000000' OR _secret='00000000-0000-0000-0000-000000000000'
 OR _name IS NULL OR char_length(btrim(_name)) NOT BETWEEN 2 AND 80 OR _name ~ '[[:cntrl:]]'
 OR _phone IS NULL OR _phone !~ '^233[0-9]{9}$' OR jsonb_typeof(_items) IS DISTINCT FROM 'array'
 OR octet_length(_items::text)>24000 THEN RAISE EXCEPTION 'Invalid request'; END IF;
 IF jsonb_array_length(_items) NOT BETWEEN 1 AND 12 THEN RAISE EXCEPTION 'Invalid cart'; END IF;
 h:=sha256(convert_to(_secret::text,'UTF8'));
 -- Serialize request admission and limits, not external calls. No inventory reservation.
 PERFORM pg_advisory_xact_lock(44196,1);
 SELECT * INTO existing FROM public.dine_in_direct_requests r WHERE r.id=_id;
 IF FOUND THEN
  IF existing.guest_hash<>h OR existing.qr_token<>_token OR existing.requested_items IS DISTINCT FROM _items
  OR (existing.customer_name IS NOT NULL AND existing.customer_name<>btrim(_name)) OR (existing.phone IS NOT NULL AND existing.phone<>_phone)
  THEN RAISE EXCEPTION 'Request unavailable'; END IF;
  RETURN existing.id;
 END IF;
 SELECT * INTO t FROM public.dine_in_direct_table(_token,_slug);
 IF NOT FOUND THEN RAISE EXCEPTION 'Restaurant ordering unavailable'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=t.seller_id FOR UPDATE;
 PERFORM 1 FROM public.dine_in_tables WHERE id=t.table_id FOR UPDATE;
 SELECT * INTO t FROM public.dine_in_direct_table(_token,_slug);
 IF NOT FOUND THEN RAISE EXCEPTION 'Restaurant ordering unavailable'; END IF;
 -- Lock config after table (same order as live submission), recheck gate.
 PERFORM 1 FROM public.dine_in_live_config WHERE seller_id=t.seller_id AND direct_enabled FOR UPDATE;
 IF NOT FOUND OR NOT public.dine_in_live_enabled(t.seller_id) THEN RAISE EXCEPTION 'Restaurant ordering unavailable'; END IF;
 IF (SELECT count(*) FROM public.dine_in_direct_requests r WHERE r.created_at>now()-interval '10 minutes')>=100
 OR (SELECT count(*) FROM public.dine_in_direct_requests r WHERE r.seller_id=t.seller_id AND r.created_at>now()-interval '10 minutes')>=20
 OR (SELECT count(*) FROM public.dine_in_direct_requests r WHERE r.table_id=t.table_id AND r.created_at>now()-interval '10 minutes')>=3
 OR (SELECT count(*) FROM public.dine_in_direct_requests r WHERE r.phone=_phone AND r.created_at>now()-interval '10 minutes')>=3
 THEN RAISE EXCEPTION 'Too many requests; ask staff'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_live_orders o WHERE o.table_id=t.table_id AND o.state<>'cancelled' AND NOT EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=o.visit_id AND b.state IN ('cash_received','momo_received'))) THEN RAISE EXCEPTION 'Previous table order unresolved'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_checkins c WHERE c.table_id=t.table_id AND c.guest_hash IS NOT NULL AND c.session_expires>now()
 AND NOT EXISTS(SELECT 1 FROM public.dine_in_direct_requests r WHERE r.visit_id=c.visit_id AND (EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=r.visit_id AND b.state IN ('cash_received','momo_received')) OR EXISTS(SELECT 1 FROM public.dine_in_live_orders o WHERE o.id=r.live_order_id AND o.state='cancelled')))) THEN RAISE EXCEPTION 'Table already in use'; END IF;
 FOR line IN SELECT value FROM jsonb_array_elements(_items) LOOP
  IF jsonb_typeof(line)<>'object' OR jsonb_typeof(line->'product_id') IS DISTINCT FROM 'string'
  OR jsonb_typeof(line->'qty') IS DISTINCT FROM 'number' OR jsonb_typeof(line->'unit_price') IS DISTINCT FROM 'number'
  OR jsonb_typeof(line->'choice_ids') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid item'; END IF;
  IF jsonb_array_length(line->'choice_ids')>100 OR (line->>'qty') !~ '^[1-9][0-9]?$' THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
  pid:=(line->>'product_id')::uuid; qty:=(line->>'qty')::int; expected:=(line->>'unit_price')::numeric;
  IF qty>10 OR expected<=0 OR expected>1000 OR expected<>round(expected,2) THEN RAISE EXCEPTION 'Invalid price or quantity'; END IF;
  units:=units+qty; IF units>30 THEN RAISE EXCEPTION 'Too many items'; END IF;
  SELECT COALESCE(array_agg(x::uuid),'{}'::uuid[]) INTO choices FROM jsonb_array_elements_text(line->'choice_ids') a(x);
  q:=public.dine_in_direct_quote(_token,_slug,pid,choices);
  IF q->>'seller_id' IS DISTINCT FROM t.seller_id::text OR q->>'product_id' IS DISTINCT FROM pid::text
  OR q->>'currency' IS DISTINCT FROM 'GHS' OR q->>'success' IS DISTINCT FROM 'true'
  OR (q->>'unit_price')::numeric IS DISTINCT FROM expected OR (q->>'available_stock')::int < qty THEN RAISE EXCEPTION 'Meal price or stock changed'; END IF;
  subtotal:=subtotal+qty*expected;
  snapshot:=snapshot||jsonb_build_array(jsonb_build_object('product_id',pid,'name',q->>'product_name','qty',qty,'unit_price',expected,'options',q->'selected_options'));
 END LOOP;
 IF subtotal<=0 OR subtotal>1000 OR EXISTS(SELECT 1 FROM (SELECT (x->>'product_id')::uuid AS id,sum((x->>'qty')::int) AS qty FROM jsonb_array_elements(snapshot) e(x) GROUP BY 1) r LEFT JOIN public.products p ON p.id=r.id WHERE p.id IS NULL OR p.stock<r.qty) THEN RAISE EXCEPTION 'Cart unavailable'; END IF;
 INSERT INTO public.dine_in_direct_requests(id,seller_id,table_id,qr_token,guest_hash,customer_name,phone,requested_items,items,table_label,dining_category,total)
 VALUES(_id,t.seller_id,t.table_id,_token,h,btrim(_name),_phone,_items,snapshot,t.table_label,public.dine_in_category_label(t.table_id),subtotal);
 RETURN _id;
END $$;

-- Only a restaurant owner can convert a pending cash request into a real order.
CREATE OR REPLACE FUNCTION public.dine_in_direct_owner_confirm(_id uuid,_accept boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.dine_in_direct_requests%ROWTYPE; DECLARE t record; DECLARE shop_slug text;
DECLARE internal_secret uuid:=gen_random_uuid(); DECLARE code text; DECLARE oid uuid; DECLARE visit uuid; DECLARE confirmed numeric; DECLARE confirmed_items jsonb;
BEGIN
 SELECT * INTO r FROM public.dine_in_direct_requests WHERE id=_id AND seller_id=auth.uid();
 IF NOT FOUND OR _accept IS NULL THEN RAISE EXCEPTION 'Order unavailable'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=r.seller_id FOR UPDATE;
 PERFORM 1 FROM public.dine_in_tables WHERE id=r.table_id FOR UPDATE;
 SELECT * INTO r FROM public.dine_in_direct_requests WHERE id=_id AND seller_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
 IF r.state='accepted' AND _accept OR r.state='declined' AND NOT _accept THEN RETURN true; END IF;
 IF r.state<>'pending' THEN RAISE EXCEPTION 'Request no longer pending'; END IF;
 IF NOT _accept THEN UPDATE public.dine_in_direct_requests SET state='declined',customer_name=NULL,phone=NULL WHERE id=_id; RETURN true; END IF;
 IF r.created_at<now()-interval '10 minutes' THEN RAISE EXCEPTION 'Request expired'; END IF;
 SELECT s.slug INTO shop_slug FROM public.seller_profiles s WHERE s.user_id=r.seller_id;
 SELECT * INTO t FROM public.dine_in_direct_table(r.qr_token,shop_slug);
 IF NOT FOUND OR t.table_id<>r.table_id OR t.seller_id<>r.seller_id THEN RAISE EXCEPTION 'Table unavailable'; END IF;
 PERFORM 1 FROM public.dine_in_live_config WHERE seller_id=r.seller_id AND direct_enabled FOR UPDATE;
 IF NOT FOUND OR NOT public.dine_in_live_enabled(r.seller_id) THEN RAISE EXCEPTION 'Restaurant ordering unavailable'; END IF;
 -- Release only a completed prior direct visit, never an unrelated guest session.
 DELETE FROM public.dine_in_checkins c USING public.dine_in_direct_requests d
 WHERE c.table_id=r.table_id AND c.visit_id=d.visit_id AND d.table_id=r.table_id AND
 (EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=d.visit_id AND b.state IN ('cash_received','momo_received'))
 OR EXISTS(SELECT 1 FROM public.dine_in_live_orders o WHERE o.id=d.live_order_id AND o.state='cancelled'));
 code:=public.dine_in_issue_checkin(r.table_id);
 IF NOT public.dine_in_join_checkin(r.qr_token,shop_slug,code,internal_secret) THEN RAISE EXCEPTION 'Table unavailable'; END IF;
 oid:=public.dine_in_submit_live_order(r.qr_token,shop_slug,internal_secret,r.id,r.requested_items);
 SELECT o.visit_id,o.total,o.items INTO visit,confirmed,confirmed_items FROM public.dine_in_live_orders o WHERE o.id=oid AND o.seller_id=r.seller_id;
 IF NOT FOUND OR confirmed IS DISTINCT FROM r.total OR confirmed_items IS DISTINCT FROM r.items THEN RAISE EXCEPTION 'Meal total changed'; END IF;
 IF NOT public.dine_in_live_owner_advance(oid,'accepted') THEN RAISE EXCEPTION 'Order unavailable'; END IF;
 UPDATE public.dine_in_direct_requests SET state='accepted',live_order_id=oid,visit_id=visit WHERE id=_id;
 -- Reject competing requests from the same table once a real order is accepted.
 UPDATE public.dine_in_direct_requests SET state='declined',customer_name=NULL,phone=NULL WHERE table_id=r.table_id AND id<>_id AND state='pending';
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_direct_status(_id uuid,_secret uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',r.id,'table_label',r.table_label,'items',r.items,'total',r.total,
 'state',CASE WHEN r.state='pending' AND r.created_at<now()-interval '10 minutes' THEN 'expired'
 WHEN r.state='accepted' THEN CASE WHEN b.state='cash_received' THEN 'paid' WHEN b.state='momo_received' THEN 'paid' ELSE o.state END ELSE r.state END,
 'paid_at',b.received_at,'created_at',r.created_at)
 FROM public.dine_in_direct_requests r LEFT JOIN public.dine_in_live_orders o ON o.id=r.live_order_id
 LEFT JOIN public.dine_in_live_bills b ON b.visit_id=r.visit_id
 WHERE r.id=_id AND r.guest_hash=sha256(convert_to(_secret::text,'UTF8'));
$$;

CREATE OR REPLACE FUNCTION public.dine_in_direct_owner_state()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('enabled',EXISTS(SELECT 1 FROM public.dine_in_live_config c WHERE c.seller_id=auth.uid() AND c.direct_enabled AND public.dine_in_live_enabled(c.seller_id)),
 'requests',COALESCE((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.created_at) FROM (
 SELECT r.id,r.table_label,r.dining_category,r.items,r.total,r.created_at,r.customer_name,r.phone,r.state
 FROM public.dine_in_direct_requests r WHERE r.seller_id=auth.uid() AND r.state='pending' AND r.created_at>=now()-interval '10 minutes'
 ORDER BY r.created_at LIMIT 100) q),'[]'::jsonb),
 'contacts',COALESCE((SELECT jsonb_agg(jsonb_build_object('order_id',r.live_order_id,'name',CASE WHEN r.created_at>=now()-interval '24 hours' THEN r.customer_name END,'phone',CASE WHEN r.created_at>=now()-interval '24 hours' THEN r.phone END))
 FROM public.dine_in_direct_requests r JOIN public.dine_in_live_orders o ON o.id=r.live_order_id
 WHERE r.seller_id=auth.uid() AND r.state='accepted' AND o.state<>'cancelled'
 AND NOT EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=r.visit_id AND b.state IN ('cash_received','momo_received'))),'[]'::jsonb));
$$;

-- One confirmation from a served direct order; existing exact amount and unresolved MoMo guards still apply.
CREATE OR REPLACE FUNCTION public.dine_in_direct_owner_cash(_id uuid,_amount numeric)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.dine_in_direct_requests%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.dine_in_direct_requests WHERE live_order_id=_id AND seller_id=auth.uid() AND state='accepted';
 IF NOT FOUND OR _amount IS DISTINCT FROM r.total THEN RAISE EXCEPTION 'Bill unavailable'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_live_orders o WHERE o.id=_id AND o.state='served') THEN RAISE EXCEPTION 'Order not served'; END IF;
 -- Existing bill helper locks visit and rejects open meals. No guest credential required.
 PERFORM public.dine_in_live_owner_request_bill(r.visit_id);
 IF NOT public.dine_in_live_owner_cash_received(r.visit_id,_amount) THEN RAISE EXCEPTION 'Cash not recorded'; END IF;
 DELETE FROM public.dine_in_checkins WHERE table_id=r.table_id AND visit_id=r.visit_id;
 UPDATE public.dine_in_direct_requests SET customer_name=NULL,phone=NULL WHERE id=r.id;
 RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.dine_in_direct_table(uuid,text),public.dine_in_direct_options(uuid,text,uuid),public.dine_in_direct_quote(uuid,text,uuid,uuid[]),public.dine_in_direct_submit(uuid,text,uuid,uuid,text,text,jsonb),public.dine_in_direct_status(uuid,uuid),public.dine_in_direct_cleanup(),public.dine_in_direct_owner_confirm(uuid,boolean),public.dine_in_direct_owner_state(),public.dine_in_direct_owner_cash(uuid,numeric) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_direct_table(uuid,text),public.dine_in_direct_options(uuid,text,uuid),public.dine_in_direct_quote(uuid,text,uuid,uuid[]),public.dine_in_direct_submit(uuid,text,uuid,uuid,text,text,jsonb),public.dine_in_direct_status(uuid,uuid),public.dine_in_direct_cleanup() TO service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_direct_owner_confirm(uuid,boolean),public.dine_in_direct_owner_state(),public.dine_in_direct_owner_cash(uuid,numeric) TO authenticated;
COMMIT;
SELECT NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE direct_enabled OR ordering_enabled OR cash_enabled OR momo_enabled OR sms_enabled) AS pilots_disabled,
 (SELECT relrowsecurity FROM pg_class WHERE oid='public.dine_in_direct_requests'::regclass) AS rls_enabled,
 NOT has_table_privilege('anon','public.dine_in_direct_requests','SELECT') AND NOT has_table_privilege('authenticated','public.dine_in_direct_requests','INSERT') AS requests_private,
 NOT has_function_privilege('anon','public.dine_in_direct_submit(uuid,text,uuid,uuid,text,text,jsonb)','EXECUTE') AND NOT has_function_privilege('authenticated','public.dine_in_direct_submit(uuid,text,uuid,uuid,text,text,jsonb)','EXECUTE') AS guest_writes_private,
 has_function_privilege('service_role','public.dine_in_direct_submit(uuid,text,uuid,uuid,text,text,jsonb)','EXECUTE') AS service_available,
 NOT has_function_privilege('anon','public.dine_in_direct_owner_confirm(uuid,boolean)','EXECUTE') AS guest_confirmation_blocked,
 NOT EXISTS(SELECT 1 FROM public.dine_in_direct_requests) AS no_requests;
