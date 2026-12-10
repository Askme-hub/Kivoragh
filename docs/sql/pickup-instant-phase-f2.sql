-- Phase F2: disabled order creation bridge. Initial test scope: free transport.
BEGIN;
ALTER TABLE public.pickup_instant_policy ADD COLUMN IF NOT EXISTS order_bridge_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS public.pickup_instant_group_requests (
 customer_id uuid NOT NULL, request_key uuid NOT NULL, request_payload jsonb NOT NULL,
 group_id uuid NOT NULL UNIQUE REFERENCES public.checkout_groups(id),
 result jsonb NOT NULL, PRIMARY KEY(customer_id,request_key)
);
CREATE TABLE IF NOT EXISTS public.pickup_instant_group_quote_links (
 instant_quote_id uuid PRIMARY KEY REFERENCES public.pickup_instant_quotes(id),
 transport_quote_id uuid NOT NULL UNIQUE REFERENCES public.pickup_transport_quotes(id),
 group_id uuid NOT NULL REFERENCES public.checkout_groups(id)
);
ALTER TABLE public.pickup_instant_group_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_instant_group_quote_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_instant_group_requests,public.pickup_instant_group_quote_links FROM PUBLIC,anon,authenticated;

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
 IF (v_review->>'transport_fee')::numeric IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'Paid transport requires evidence integration'; END IF;
 FOR v_shop IN SELECT value FROM jsonb_array_elements(v_review->'shops') ORDER BY value->>'quote_id' LOOP
 SELECT * INTO STRICT v_q FROM public.pickup_instant_quotes WHERE id=(v_shop->>'quote_id')::uuid AND customer_id=v_user;
 IF (v_q.price_snapshot->>'transport_fee')::numeric IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'Paid transport not supported'; END IF;
 IF EXISTS(SELECT 1 FROM public.pickup_order_assignments a JOIN public.orders o ON o.id=a.order_id JOIN public.pickup_transport_quotes t ON t.id=a.quote_id WHERE a.customer_id=v_user AND a.seller_id=v_q.seller_id AND o.status='pending_payment' AND o.payment_status='pending' AND public.pickup_instant_cart_key(t.items)=v_q.cart_items) THEN RAISE EXCEPTION 'Recover existing pending order first'; END IF;
 v_cart:=public.pickup_quote_cart(v_q.cart_items);
 SELECT id INTO STRICT v_partnership FROM public.seller_pickup_partnerships WHERE seller_id=v_q.seller_id AND station_id=v_q.station_id AND status='active';
 SELECT o.id INTO v_offer FROM public.pickup_partnership_offers o JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id AND d.decision='accepted' WHERE o.partnership_id=v_partnership ORDER BY o.version_number DESC LIMIT 1;
 IF v_offer IS NULL THEN RAISE EXCEPTION 'Accepted agreement required'; END IF;
 v_now:=clock_timestamp();
 IF v_q.expires_at<=v_now THEN RAISE EXCEPTION 'Quote expired'; END IF;
 -- Null carrier fields are intentional. Any incompatible legacy constraint rolls back the entire transaction.
 INSERT INTO public.pickup_transport_quotes(customer_id,seller_id,station_id,partnership_id,accepted_offer_id,items,status,created_at,request_expires_at,parcel_size,handling_fee,transport_fee,carrier_name,carrier_reference,quoted_at,quote_expires_at)
 VALUES(v_user,v_q.seller_id,v_q.station_id,v_partnership,v_offer,v_cart->'items','quoted',v_now,v_q.expires_at,v_q.price_snapshot->>'parcel_size',(v_q.price_snapshot->>'handling_fee')::numeric,0,NULL,NULL,v_now,v_q.expires_at) RETURNING id INTO v_legacy;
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
 to_regprocedure('public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)') IS NOT NULL AS bridge_installed,
 NOT has_function_privilege('authenticated','public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)','EXECUTE') AS customer_execution_blocked
 FROM public.pickup_instant_policy WHERE id=true;
-- Inspect carrier constraints and actual master-payment finalization before activation.
SELECT conname AS constraint_name,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='public.pickup_transport_quotes'::regclass ORDER BY conname;
SELECT p.proname AS function_name,pg_get_functiondef(p.oid) AS definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f' AND (p.proname LIKE '%checkout_group%final%' OR p.proname LIKE '%final%checkout_group%' OR p.proname LIKE '%checkout_group%receipt%') ORDER BY p.proname;
