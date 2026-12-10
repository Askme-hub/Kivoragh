-- Phase F3: explicit origin and post-payment carrier evidence.
-- Prerequisites: F1/F2 applied. No order/payment gate is enabled here.
BEGIN;
DO $guard$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled AND NOT order_bridge_enabled) THEN RAISE EXCEPTION 'Disable instant checkout and bridge before migration'; END IF;
 IF to_regprocedure('public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)') IS NULL THEN RAISE EXCEPTION 'Install Phase F2 first'; END IF;
END;
$guard$;

ALTER TABLE public.pickup_transport_quotes ADD COLUMN IF NOT EXISTS instant_quote_id uuid REFERENCES public.pickup_instant_quotes(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX IF NOT EXISTS pickup_transport_quotes_instant_origin_unique ON public.pickup_transport_quotes(instant_quote_id) WHERE instant_quote_id IS NOT NULL;
ALTER TABLE public.pickup_transport_quotes DROP CONSTRAINT IF EXISTS pickup_transport_quotes_check2;
ALTER TABLE public.pickup_transport_quotes ADD CONSTRAINT pickup_transport_quotes_check2 CHECK (
 (
 instant_quote_id IS NULL AND (
  (status IN ('requested','declined','cancelled') AND parcel_size IS NULL AND handling_fee IS NULL AND transport_fee IS NULL AND carrier_name IS NULL AND carrier_reference IS NULL AND quoted_at IS NULL AND quote_expires_at IS NULL)
  OR (status IN ('quoted','cancelled') AND parcel_size IS NOT NULL AND handling_fee IS NOT NULL AND transport_fee IS NOT NULL AND carrier_name IS NOT NULL AND carrier_reference IS NOT NULL AND quoted_at IS NOT NULL AND quote_expires_at IS NOT NULL AND quote_expires_at>quoted_at)
 )
 )
 OR (
 instant_quote_id IS NOT NULL AND status IN ('quoted','cancelled')
 AND parcel_size IS NOT NULL AND handling_fee IS NOT NULL AND transport_fee IS NOT NULL
 AND quoted_at IS NOT NULL AND quote_expires_at IS NOT NULL AND quote_expires_at>quoted_at
 AND ((carrier_name IS NULL AND carrier_reference IS NULL) OR (carrier_name IS NOT NULL AND carrier_reference IS NOT NULL))
 )
);
-- Keep direct client writes blocked; manual quote RPCs continue to work.
REVOKE INSERT,UPDATE,DELETE ON public.pickup_transport_quotes FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.pickup_guard_instant_quote_origin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_q public.pickup_instant_quotes%ROWTYPE;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.instant_quote_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO v_q FROM public.pickup_instant_quotes WHERE id=NEW.instant_quote_id;
  IF NOT FOUND OR v_q.customer_id IS DISTINCT FROM NEW.customer_id OR v_q.seller_id IS DISTINCT FROM NEW.seller_id OR v_q.station_id IS DISTINCT FROM NEW.station_id
   OR v_q.cart_items IS DISTINCT FROM public.pickup_instant_cart_key(NEW.items)
   OR v_q.price_snapshot->>'parcel_size' IS DISTINCT FROM NEW.parcel_size
   OR (v_q.price_snapshot->>'handling_fee')::numeric IS DISTINCT FROM NEW.handling_fee
   OR (v_q.price_snapshot->>'transport_fee')::numeric IS DISTINCT FROM NEW.transport_fee
   OR v_q.expires_at IS DISTINCT FROM NEW.quote_expires_at
   OR v_q.expires_at<=clock_timestamp()
   OR NEW.carrier_name IS NOT NULL OR NEW.carrier_reference IS NOT NULL
  THEN RAISE EXCEPTION 'Instant quotation origin mismatch'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.instant_quote_id IS DISTINCT FROM NEW.instant_quote_id THEN RAISE EXCEPTION 'Quotation origin is immutable'; END IF;
 IF OLD.instant_quote_id IS NULL THEN RETURN NEW; END IF;
 IF (to_jsonb(OLD)-ARRAY['carrier_name','carrier_reference','status']) IS DISTINCT FROM (to_jsonb(NEW)-ARRAY['carrier_name','carrier_reference','status'])
 THEN RAISE EXCEPTION 'Instant quotation terms are immutable'; END IF;
 IF ROW(OLD.carrier_name,OLD.carrier_reference) IS DISTINCT FROM ROW(NEW.carrier_name,NEW.carrier_reference) THEN
  IF OLD.carrier_name IS NOT NULL OR OLD.carrier_reference IS NOT NULL OR NEW.carrier_name IS NULL OR NEW.carrier_reference IS NULL THEN RAISE EXCEPTION 'Carrier evidence is immutable'; END IF;
  IF auth.uid() IS DISTINCT FROM OLD.seller_id OR NOT EXISTS(
   SELECT 1 FROM public.pickup_order_assignments a JOIN public.orders o ON o.id=a.order_id
   JOIN public.pickup_payment_requests r ON r.order_id=o.id AND r.customer_id=a.customer_id AND r.reference=o.payment_reference AND r.amount=a.order_total
   JOIN public.pickup_instant_group_quote_links l ON l.transport_quote_id=OLD.id AND l.instant_quote_id=OLD.instant_quote_id
   JOIN public.checkout_group_orders g ON g.group_id=l.group_id AND g.order_id=o.id
   JOIN public.checkout_group_payment_allocations x ON x.group_id=g.group_id AND x.order_id=o.id AND x.internal_reference=r.reference AND x.allocated_amount=r.amount
   JOIN public.checkout_group_payment_receipts rc ON rc.group_id=g.group_id
   WHERE a.quote_id=OLD.id AND a.seller_id=auth.uid() AND o.user_id=a.customer_id AND o.payment_status='paid' AND o.payment_method='online' AND o.status NOT IN ('cancelled','pending_payment') AND o.refund_status='none'
   AND o.total=a.order_total AND o.amount_paid=a.order_total AND o.store_credit_applied=0
  ) THEN RAISE EXCEPTION 'Verified paid instant order required'; END IF;
 END IF;
 RETURN NEW;
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_guard_instant_quote_origin() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS pickup_guard_instant_quote_origin ON public.pickup_transport_quotes;
CREATE TRIGGER pickup_guard_instant_quote_origin BEFORE INSERT OR UPDATE ON public.pickup_transport_quotes FOR EACH ROW EXECUTE FUNCTION public.pickup_guard_instant_quote_origin();

CREATE OR REPLACE FUNCTION public.pickup_record_instant_carrier(_order_id uuid,_carrier_name text,_carrier_reference text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_user uuid:=auth.uid(); v_a public.pickup_order_assignments%ROWTYPE; v_q public.pickup_transport_quotes%ROWTYPE;
 v_name text:=trim(coalesce(_carrier_name,'')); v_ref text:=trim(coalesce(_carrier_reference,''));
BEGIN
 IF v_user IS NULL OR NOT public.is_approved_seller(v_user) THEN RAISE EXCEPTION 'Approved seller required'; END IF;
 IF char_length(v_name) NOT BETWEEN 2 AND 100 OR char_length(v_ref) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Enter actual carrier details'; END IF;
 SELECT * INTO v_a FROM public.pickup_order_assignments WHERE order_id=_order_id AND seller_id=v_user;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
 PERFORM 1 FROM public.orders WHERE id=_order_id FOR UPDATE;
 SELECT * INTO v_q FROM public.pickup_transport_quotes WHERE id=v_a.quote_id AND instant_quote_id IS NOT NULL AND seller_id=v_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Instant order unavailable'; END IF;
 IF v_q.carrier_name IS NOT NULL OR v_q.carrier_reference IS NOT NULL THEN
  IF ROW(v_q.carrier_name,v_q.carrier_reference) IS NOT DISTINCT FROM ROW(v_name,v_ref) THEN RETURN 'already_recorded'; END IF;
  RAISE EXCEPTION 'Carrier details are locked; contact support';
 END IF;
 UPDATE public.pickup_transport_quotes SET carrier_name=v_name,carrier_reference=v_ref WHERE id=v_q.id;
 RETURN 'recorded';
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_record_instant_carrier(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_record_instant_carrier(uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.pickup_instant_carrier_workspace(_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_user uuid:=auth.uid(); v_rows jsonb;
BEGIN
 IF v_user IS NULL OR NOT public.is_approved_seller(v_user) THEN RAISE EXCEPTION 'Approved seller required'; END IF;
 IF _offset IS NULL OR _offset NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'Invalid page'; END IF;
 SELECT coalesce(jsonb_agg(t.data ORDER BY t.created_at DESC,t.order_id DESC),'[]'::jsonb) INTO v_rows FROM (
 SELECT a.order_id,o.created_at,jsonb_build_object('order_id',a.order_id,'order_number',o.order_number,'station_name',a.station_snapshot->>'name','transport_fee',a.transport_fee,'carrier_name',q.carrier_name,'carrier_reference',q.carrier_reference,'can_record',q.carrier_name IS NULL AND q.carrier_reference IS NULL) data
 FROM public.pickup_order_assignments a JOIN public.orders o ON o.id=a.order_id
 JOIN public.pickup_transport_quotes q ON q.id=a.quote_id AND q.instant_quote_id IS NOT NULL
 JOIN public.pickup_payment_requests r ON r.order_id=o.id AND r.customer_id=a.customer_id AND r.reference=o.payment_reference AND r.amount=a.order_total
 WHERE a.seller_id=v_user AND o.user_id=a.customer_id AND o.payment_status='paid' AND o.payment_method='online' AND o.status NOT IN ('cancelled','pending_payment') AND o.refund_status='none' AND o.total=a.order_total AND o.amount_paid=a.order_total AND o.store_credit_applied=0
 ORDER BY o.created_at DESC,a.order_id DESC LIMIT 25 OFFSET _offset
 ) t;
 RETURN jsonb_build_object('orders',v_rows);
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_instant_carrier_workspace(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_instant_carrier_workspace(integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.pickup_prepare_instant_group(
 _request_key uuid,_address_id uuid,_shops jsonb,_delivery_name text,_delivery_phone text,_expected_total numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE
 v_user uuid:=auth.uid(); v_name text:=trim(coalesce(_delivery_name,'')); v_phone text;
 v_request jsonb; v_old public.pickup_instant_group_requests%ROWTYPE;
 v_review jsonb; v_shop jsonb; v_q public.pickup_instant_quotes%ROWTYPE;
 v_ids uuid[]; v_cart jsonb; v_partnership uuid; v_offer uuid; v_legacy uuid;
 v_quotes jsonb:='[]'; v_links jsonb:='[]'; v_result jsonb; v_group uuid; v_now timestamptz;
BEGIN
 IF v_user IS NULL OR _request_key IS NULL OR _address_id IS NULL THEN RAISE EXCEPTION 'Customer and request required'; END IF;
 IF _shops IS NULL OR jsonb_typeof(_shops)<>'array' THEN RAISE EXCEPTION 'Invalid shops'; END IF;
 IF jsonb_array_length(_shops) NOT BETWEEN 2 AND 10 OR octet_length(_shops::text)>200000 THEN RAISE EXCEPTION 'Invalid group size'; END IF;
 IF _expected_total IS NULL OR _expected_total='NaN'::numeric OR _expected_total<=0 OR _expected_total>1000000000 OR _expected_total<>round(_expected_total,2) THEN RAISE EXCEPTION 'Invalid total'; END IF;
 v_phone:=public.cod_normalize_phone(_delivery_phone);
 IF v_phone IS NULL OR char_length(v_name) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'Invalid collection contact'; END IF;
 v_request:=jsonb_build_object('address_id',_address_id,'shops',_shops,'delivery_name',v_name,'delivery_phone',v_phone,'total',_expected_total);
 PERFORM pg_advisory_xact_lock(hashtextextended('grouped-pickup-customer:'||v_user::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('pickup-quote:'||v_user::text,0));
 SELECT * INTO v_old FROM public.pickup_instant_group_requests WHERE customer_id=v_user AND request_key=_request_key;
 IF FOUND THEN
 IF v_old.request_payload IS DISTINCT FROM v_request THEN RAISE EXCEPTION 'Checkout request details are locked'; END IF;
 RETURN v_old.result||jsonb_build_object('already_created',true);
 END IF;
 PERFORM 1 FROM public.pickup_instant_policy WHERE id=true AND enabled AND order_bridge_enabled AND grouped_review_enabled AND confirmation_enabled AND preview_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Instant order creation disabled'; END IF;
 PERFORM 1 FROM public.checkout_group_settings WHERE id=true AND grouped_checkout_enabled AND grouped_prepaid_enabled AND maximum_sellers>=jsonb_array_length(_shops) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Grouped checkout disabled'; END IF;
 PERFORM 1 FROM public.pickup_settings WHERE id=true AND partner_checkout_enabled AND partner_payment_enabled AND quote_requests_enabled AND parcel_operations_enabled AND collection_verification_enabled AND verification_method='otp' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Partner checkout disabled'; END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_groups WHERE customer_id=v_user AND request_key=_request_key) THEN RAISE EXCEPTION 'Request key already used'; END IF;
 SELECT array_agg((value->>'quote_id')::uuid) INTO v_ids FROM jsonb_array_elements(_shops);
 IF (SELECT count(*) FROM public.pickup_instant_quotes WHERE id=ANY(v_ids) AND customer_id=v_user AND address_id=_address_id)<>jsonb_array_length(_shops) THEN RAISE EXCEPTION 'Quotation unavailable or duplicated'; END IF;
 PERFORM 1 FROM public.pickup_stations WHERE id IN(SELECT station_id FROM public.pickup_instant_quotes WHERE id=ANY(v_ids)) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.seller_profiles WHERE user_id IN(SELECT seller_id FROM public.pickup_instant_quotes WHERE id=ANY(v_ids)) ORDER BY user_id FOR SHARE;
 PERFORM 1 FROM public.seller_pickup_partnerships p WHERE EXISTS(SELECT 1 FROM public.pickup_instant_quotes q WHERE q.id=ANY(v_ids) AND q.station_id=p.station_id AND q.seller_id=p.seller_id) ORDER BY p.id FOR SHARE;
 PERFORM 1 FROM public.addresses WHERE id=_address_id AND user_id=v_user FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Address unavailable'; END IF;
 PERFORM 1 FROM public.pickup_instant_quotes WHERE id=ANY(v_ids) ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.pickup_instant_group_quote_links WHERE instant_quote_id=ANY(v_ids)) THEN RAISE EXCEPTION 'Quotation already ordered'; END IF;
 PERFORM 1 FROM public.products WHERE id IN(SELECT (i.value->>'product_id')::uuid FROM public.pickup_instant_quotes q CROSS JOIN LATERAL jsonb_array_elements(q.cart_items) i WHERE q.id=ANY(v_ids)) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.pickup_instant_transport_rates r WHERE EXISTS(SELECT 1 FROM public.seller_pickup_partnerships p JOIN public.pickup_instant_quotes q ON q.station_id=p.station_id AND q.seller_id=p.seller_id WHERE p.id=r.partnership_id AND q.id=ANY(v_ids)) ORDER BY r.partnership_id FOR SHARE;
 PERFORM 1 FROM public.pickup_instant_product_profiles WHERE product_id IN(SELECT (i.value->>'product_id')::uuid FROM public.pickup_instant_quotes q CROSS JOIN LATERAL jsonb_array_elements(q.cart_items) i WHERE q.id=ANY(v_ids)) ORDER BY product_id FOR SHARE;
 PERFORM 1 FROM public.pickup_instant_bundles WHERE id IN(SELECT (price_snapshot->>'bundle_id')::uuid FROM public.pickup_instant_quotes WHERE id=ANY(v_ids)) ORDER BY id FOR SHARE;
 v_review:=public.pickup_review_grouped_instant_quotes(_address_id,_shops);
 IF (v_review->>'total')::numeric IS DISTINCT FROM _expected_total THEN RAISE EXCEPTION 'Price changed'; END IF;
 FOR v_shop IN SELECT value FROM jsonb_array_elements(v_review->'shops') ORDER BY value->>'quote_id' LOOP
 SELECT * INTO STRICT v_q FROM public.pickup_instant_quotes WHERE id=(v_shop->>'quote_id')::uuid AND customer_id=v_user;
 IF EXISTS(SELECT 1 FROM public.pickup_order_assignments a JOIN public.orders o ON o.id=a.order_id JOIN public.pickup_transport_quotes t ON t.id=a.quote_id WHERE a.customer_id=v_user AND a.seller_id=v_q.seller_id AND o.status='pending_payment' AND o.payment_status='pending' AND public.pickup_instant_cart_key(t.items)=v_q.cart_items) THEN RAISE EXCEPTION 'Recover existing pending order first'; END IF;
 v_cart:=public.pickup_quote_cart(v_q.cart_items);
 SELECT id INTO STRICT v_partnership FROM public.seller_pickup_partnerships WHERE seller_id=v_q.seller_id AND station_id=v_q.station_id AND status='active';
 SELECT o.id INTO v_offer FROM public.pickup_partnership_offers o JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id AND d.decision='accepted' WHERE o.partnership_id=v_partnership ORDER BY o.version_number DESC LIMIT 1;
 IF v_offer IS NULL THEN RAISE EXCEPTION 'Accepted agreement required'; END IF;
 v_now:=clock_timestamp();
 IF v_q.expires_at<=v_now THEN RAISE EXCEPTION 'Quote expired'; END IF;
 -- Explicit instant origin; actual carrier evidence is recorded after payment.
 INSERT INTO public.pickup_transport_quotes(customer_id,seller_id,station_id,partnership_id,accepted_offer_id,items,status,created_at,request_expires_at,parcel_size,handling_fee,transport_fee,carrier_name,carrier_reference,quoted_at,quote_expires_at,instant_quote_id)
 VALUES(v_user,v_q.seller_id,v_q.station_id,v_partnership,v_offer,v_cart->'items','quoted',v_now,v_q.expires_at,v_q.price_snapshot->>'parcel_size',(v_q.price_snapshot->>'handling_fee')::numeric,(v_q.price_snapshot->>'transport_fee')::numeric,NULL,NULL,v_now,v_q.expires_at,v_q.id) RETURNING id INTO v_legacy;
 v_quotes:=v_quotes||jsonb_build_array(jsonb_build_object('quote_id',v_legacy,'expected_total',(v_q.price_snapshot->>'total')::numeric,'items',v_q.price_snapshot->'item_prices'));
 v_links:=v_links||jsonb_build_array(jsonb_build_object('instant_quote_id',v_q.id,'transport_quote_id',v_legacy));
 END LOOP;
 v_result:=public.create_grouped_pickup_checkout(v_user,_request_key,v_quotes,v_name,v_phone,_expected_total);
 IF (v_result->>'already_created')::boolean IS DISTINCT FROM false OR (v_result->>'total')::numeric IS DISTINCT FROM _expected_total THEN RAISE EXCEPTION 'Group reconciliation failed'; END IF;
 v_group:=(v_result->>'group_id')::uuid;
 INSERT INTO public.pickup_instant_group_requests VALUES(v_user,_request_key,v_request,v_group,v_result);
 INSERT INTO public.pickup_instant_group_quote_links SELECT (value->>'instant_quote_id')::uuid,(value->>'transport_quote_id')::uuid,v_group FROM jsonb_array_elements(v_links);
 RETURN v_result;
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric) FROM PUBLIC,anon,authenticated,service_role;

COMMIT;
SELECT enabled AS instant_checkout_enabled,order_bridge_enabled,
 EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.pickup_transport_quotes'::regclass AND conname='pickup_transport_quotes_check2' AND pg_get_constraintdef(oid) LIKE '%instant_quote_id%') AS origin_constraint_installed,
 EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.pickup_transport_quotes'::regclass AND tgname='pickup_guard_instant_quote_origin' AND tgenabled<>'D') AS evidence_guard_installed,
 NOT has_function_privilege('authenticated','public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)','EXECUTE') AS customer_order_execution_blocked
FROM public.pickup_instant_policy WHERE id=true;
