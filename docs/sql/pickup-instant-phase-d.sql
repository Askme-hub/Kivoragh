BEGIN;
-- Exact seller-certified packing combinations. No size-by-count guessing.
CREATE TABLE IF NOT EXISTS public.pickup_instant_bundles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 seller_id uuid NOT NULL,
 items jsonb NOT NULL CHECK(jsonb_typeof(items)='array'),
 parcel_size text NOT NULL CHECK(parcel_size IN ('small','medium','large')),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(seller_id,items)
);
ALTER TABLE public.pickup_instant_bundles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_instant_bundles FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.pickup_instant_bundles TO authenticated;
DROP POLICY IF EXISTS instant_bundle_owner_read ON public.pickup_instant_bundles;
CREATE POLICY instant_bundle_owner_read ON public.pickup_instant_bundles FOR SELECT TO authenticated USING(seller_id=auth.uid());

CREATE OR REPLACE FUNCTION public.pickup_instant_cart_key(_items jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $f$
 SELECT coalesce(jsonb_agg(jsonb_build_object('product_id', (value->>'product_id')::uuid,'qty',(value->>'qty')::integer) ORDER BY (value->>'product_id')::uuid),'[]'::jsonb)
 FROM jsonb_array_elements(_items)
$f$;
REVOKE ALL ON FUNCTION public.pickup_instant_cart_key(jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.pickup_save_instant_bundle(_items jsonb,_parcel_size text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_user uuid:=auth.uid(); v_cart jsonb; v_key jsonb; v_id uuid;
BEGIN
 IF v_user IS NULL OR NOT public.is_approved_seller(v_user) THEN RAISE EXCEPTION 'Approved seller required'; END IF;
 IF _parcel_size IS NULL OR _parcel_size NOT IN ('small','medium','large') THEN RAISE EXCEPTION 'Invalid packing size'; END IF;
 v_cart:=public.pickup_quote_cart(_items);
 IF (v_cart->>'seller_id')::uuid IS DISTINCT FROM v_user THEN RAISE EXCEPTION 'Own products required'; END IF;
 v_key:=public.pickup_instant_cart_key(v_cart->'items');
 IF (SELECT sum((value->>'qty')::integer) FROM jsonb_array_elements(v_key))<2 THEN RAISE EXCEPTION 'Use single-unit classification for one item'; END IF;
 INSERT INTO public.pickup_instant_bundles(seller_id,items,parcel_size)
 VALUES(v_user,v_key,_parcel_size)
 ON CONFLICT(seller_id,items) DO UPDATE SET parcel_size=excluded.parcel_size,updated_at=now()
 RETURNING id INTO v_id;
 RETURN v_id;
END;
$f$;
CREATE OR REPLACE FUNCTION public.pickup_remove_instant_bundle(_bundle_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 DELETE FROM public.pickup_instant_bundles WHERE id=_bundle_id AND seller_id=auth.uid();
 RETURN FOUND;
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_save_instant_bundle(jsonb,text),public.pickup_remove_instant_bundle(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_save_instant_bundle(jsonb,text),public.pickup_remove_instant_bundle(uuid) TO authenticated;

ALTER TABLE public.pickup_instant_quotes ADD COLUMN IF NOT EXISTS cart_items jsonb;
ALTER TABLE public.pickup_instant_policy ADD COLUMN IF NOT EXISTS bundle_preview_enabled boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.pickup_preview_instant_price_v2(_station_id uuid,_address_id uuid,_items jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_user uuid:=auth.uid(); v_cart jsonb; v_key jsonb; v_seller uuid; v_size text; v_bundle uuid;
 v_directory jsonb; v_options jsonb; v_station jsonb; v_rates public.pickup_instant_transport_rates%ROWTYPE;
 v_subtotal numeric; v_prices jsonb; v_transport numeric; v_handling numeric; v_units integer;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND preview_enabled)
 OR NOT EXISTS(SELECT 1 FROM public.pickup_settings WHERE id=true AND quote_requests_enabled)
 THEN RETURN jsonb_build_object('available',false,'reason','disabled'); END IF;
 v_cart:=public.pickup_quote_cart(_items);
 v_key:=public.pickup_instant_cart_key(v_cart->'items');
 v_seller:=(v_cart->>'seller_id')::uuid;
 IF v_seller=v_user OR public.is_pickup_member(_station_id) THEN RETURN jsonb_build_object('available',false,'reason','independent_customer_required'); END IF;
 v_directory:=public.pickup_nearby_seller_locations(v_seller,_address_id);
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_directory->'stations') s WHERE s->>'station_id'=_station_id::text)
 THEN RETURN jsonb_build_object('available',false,'reason','station_unavailable'); END IF;
 v_options:=public.pickup_quote_options(_items);
 SELECT s INTO v_station FROM jsonb_array_elements(v_options->'stations') s WHERE s->>'station_id'=_station_id::text;
 IF v_station IS NULL THEN RETURN jsonb_build_object('available',false,'reason','station_unavailable'); END IF;
 SELECT r.* INTO v_rates FROM public.pickup_instant_transport_rates r
 JOIN public.seller_pickup_partnerships p ON p.id=r.partnership_id
 WHERE p.seller_id=v_seller AND r.seller_id=v_seller AND p.station_id=_station_id AND p.status='active' AND r.enabled;
 IF NOT FOUND THEN RETURN jsonb_build_object('available',false,'reason','transport_rates_unavailable'); END IF;
 SELECT sum((value->>'qty')::integer) INTO v_units FROM jsonb_array_elements(v_key);
 IF v_units=1 THEN
 SELECT parcel_size INTO v_size FROM public.pickup_instant_product_profiles WHERE product_id=(v_key->0->>'product_id')::uuid AND seller_id=v_seller;
 ELSE
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND bundle_preview_enabled)
 THEN RETURN jsonb_build_object('available',false,'reason','manual_required'); END IF;
 SELECT id,parcel_size INTO v_bundle,v_size FROM public.pickup_instant_bundles WHERE seller_id=v_seller AND items=v_key;
 END IF;
 IF v_size IS NULL THEN RETURN jsonb_build_object('available',false,'reason','manual_required'); END IF;
 SELECT sum(p.price*(i.value->>'qty')::integer),
 jsonb_agg(jsonb_build_object('product_id',p.id,'qty',(i.value->>'qty')::integer,'price',p.price) ORDER BY p.id)
 INTO v_subtotal,v_prices
 FROM jsonb_array_elements(v_key) i JOIN public.products p ON p.id=(i.value->>'product_id')::uuid
 WHERE p.seller_id=v_seller AND p.approval_status='approved' AND p.stock>=(i.value->>'qty')::integer
 AND p.price>0 AND p.price<>'NaN'::numeric AND p.price=round(p.price,2);
 IF v_prices IS NULL OR jsonb_array_length(v_prices)<>jsonb_array_length(v_key) THEN RAISE EXCEPTION 'Product unavailable'; END IF;
 v_transport:=CASE v_size WHEN 'small' THEN v_rates.small_fee WHEN 'medium' THEN v_rates.medium_fee WHEN 'large' THEN v_rates.large_fee END;
 v_handling:=CASE v_size WHEN 'small' THEN (v_station->>'small_fee')::numeric WHEN 'medium' THEN (v_station->>'medium_fee')::numeric WHEN 'large' THEN (v_station->>'large_fee')::numeric END;
 IF v_transport IS NULL OR v_handling IS NULL OR v_transport<0 OR v_handling<0 THEN RETURN jsonb_build_object('available',false,'reason','pricing_unavailable'); END IF;
 RETURN jsonb_build_object('available',true,'parcel_size',v_size,'product_subtotal',v_subtotal,'transport_fee',v_transport,'handling_fee',v_handling,'delivery_total',v_transport+v_handling,'total',v_subtotal+v_transport+v_handling,'item_prices',v_prices,'bundle_id',v_bundle);
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_preview_instant_price_v2(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_preview_instant_price_v2(uuid,uuid,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.pickup_instant_quote_workspace_v2(_station_id uuid,_address_id uuid,_items jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_user uuid:=auth.uid(); v_cart jsonb; v_key jsonb; v_enabled boolean; v_quote jsonb;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.addresses WHERE id=_address_id AND user_id=v_user) THEN RAISE EXCEPTION 'Delivery address unavailable'; END IF;
 v_cart:=public.pickup_quote_cart(_items);
 v_key:=public.pickup_instant_cart_key(v_cart->'items');
 SELECT confirmation_enabled AND preview_enabled AND (bundle_preview_enabled OR (jsonb_array_length(v_key)=1 AND (v_key->0->>'qty')='1')) INTO v_enabled FROM public.pickup_instant_policy WHERE id=true;
 SELECT jsonb_build_object('id',q.id,'expires_at',q.expires_at,'price',q.price_snapshot) INTO v_quote FROM public.pickup_instant_quotes q
 WHERE q.customer_id=v_user AND q.seller_id=(v_cart->>'seller_id')::uuid AND q.station_id=_station_id AND q.address_id=_address_id AND q.cart_items=v_key AND q.expires_at>now()
 ORDER BY q.created_at DESC,q.id DESC LIMIT 1;
 RETURN jsonb_build_object('enabled',coalesce(v_enabled,false),'quote',v_quote);
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_instant_quote_workspace_v2(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_instant_quote_workspace_v2(uuid,uuid,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.pickup_confirm_instant_quote_v2(
 _station_id uuid, _address_id uuid, _items jsonb, _expected jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
 v_user uuid := auth.uid(); v_cart jsonb; v_seller uuid; v_product uuid;
 v_key jsonb; v_units integer; v_partnership uuid; v_preview jsonb; v_price jsonb;
 v_quote public.pickup_instant_quotes%ROWTYPE; v_now timestamptz;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _expected IS NULL OR jsonb_typeof(_expected)<>'object'
 THEN RAISE EXCEPTION 'Review the price first'; END IF;
 IF _items IS NULL OR jsonb_typeof(_items)<>'array'
 THEN RAISE EXCEPTION 'Invalid cart'; END IF;
 -- Serialize per-buyer requests, including manual quote submissions.
 PERFORM pg_advisory_xact_lock(hashtextextended('pickup-quote:'||v_user::text,0));
 PERFORM 1 FROM public.pickup_instant_policy WHERE id=true
 AND preview_enabled AND confirmation_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Instant quotations disabled'; END IF;
 PERFORM 1 FROM public.pickup_settings WHERE id=true AND quote_requests_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Quotation service disabled'; END IF;
 v_cart:=public.pickup_quote_cart(_items);
 v_seller:=(v_cart->>'seller_id')::uuid;
 v_key:=public.pickup_instant_cart_key(v_cart->'items');
 v_product:=(v_key->0->>'product_id')::uuid;
 SELECT sum((value->>'qty')::integer) INTO v_units FROM jsonb_array_elements(v_key);
 PERFORM 1 FROM public.pickup_stations WHERE id=_station_id AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Station unavailable'; END IF;
 PERFORM 1 FROM public.seller_profiles WHERE user_id=v_seller AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Seller unavailable'; END IF;
 SELECT id INTO v_partnership FROM public.seller_pickup_partnerships
 WHERE seller_id=v_seller AND station_id=_station_id AND status='active' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active partnership required'; END IF;
 PERFORM 1 FROM public.addresses WHERE id=_address_id AND user_id=v_user FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Delivery address unavailable'; END IF;
 PERFORM 1 FROM public.products WHERE id IN (SELECT (value->>'product_id')::uuid FROM jsonb_array_elements(v_key)) ORDER BY id FOR SHARE;
 PERFORM 1 FROM public.pickup_instant_transport_rates WHERE partnership_id=v_partnership
 AND seller_id=v_seller AND enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Instant rates unavailable'; END IF;
 IF v_units=1 THEN
 PERFORM 1 FROM public.pickup_instant_product_profiles WHERE product_id=v_product AND seller_id=v_seller AND parcel_size IS NOT NULL FOR SHARE;
 ELSE
 PERFORM 1 FROM public.pickup_instant_bundles WHERE seller_id=v_seller AND items=v_key FOR SHARE;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Manual quotation required'; END IF;

 v_preview:=public.pickup_preview_instant_price_v2(_station_id,_address_id,_items);
 IF (v_preview->>'available') IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'Instant price unavailable'; END IF;
 v_price:=v_preview-'available';
 IF v_price IS DISTINCT FROM _expected THEN RAISE EXCEPTION 'Price changed; refresh and review'; END IF;

 v_now:=clock_timestamp();
 IF EXISTS (SELECT 1 FROM public.pickup_transport_quotes q
 WHERE q.customer_id=v_user AND q.station_id=_station_id AND public.pickup_instant_cart_key(q.items)=v_key
 AND ((q.status='requested' AND q.request_expires_at>v_now)
 OR (q.status='quoted' AND q.quote_expires_at>v_now)))
 THEN RAISE EXCEPTION 'An active manual quotation exists'; END IF;

 SELECT * INTO v_quote FROM public.pickup_instant_quotes q
 WHERE q.customer_id=v_user AND q.seller_id=v_seller AND q.station_id=_station_id
 AND q.address_id=_address_id AND q.cart_items=v_key
 AND q.expires_at>v_now AND q.price_snapshot=v_price
 ORDER BY q.created_at DESC,q.id DESC LIMIT 1;
 IF NOT FOUND THEN
  IF (SELECT count(*) FROM public.pickup_instant_quotes
      WHERE customer_id=v_user AND created_at>v_now-interval '1 hour')>=5
  THEN RAISE EXCEPTION 'Instant quotation limit reached; try later'; END IF;
  INSERT INTO public.pickup_instant_quotes
   (customer_id,seller_id,station_id,address_id,product_id,cart_items,price_snapshot,created_at,expires_at)
  VALUES(v_user,v_seller,_station_id,_address_id,v_product,v_key,v_price,v_now,v_now+interval '15 minutes')
  RETURNING * INTO v_quote;
 END IF;
 RETURN jsonb_build_object('id',v_quote.id,'expires_at',v_quote.expires_at,'price',v_quote.price_snapshot);
END;
$function$;

REVOKE ALL ON FUNCTION public.pickup_confirm_instant_quote_v2(uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_confirm_instant_quote_v2(uuid,uuid,jsonb,jsonb) TO authenticated;
UPDATE public.pickup_instant_policy SET bundle_preview_enabled=true,updated_at=now() WHERE id=true AND preview_enabled AND confirmation_enabled AND NOT enabled;
COMMIT;
SELECT enabled AS instant_checkout_enabled,preview_enabled,confirmation_enabled,bundle_preview_enabled FROM public.pickup_instant_policy WHERE id=true;
