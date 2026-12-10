BEGIN;
ALTER TABLE public.pickup_instant_policy ADD COLUMN IF NOT EXISTS grouped_review_enabled boolean NOT NULL DEFAULT false;

-- Read-only combined review of existing, confirmed instant quotes.
-- Never creates orders, payment requests, bookings or reservations.
CREATE OR REPLACE FUNCTION public.pickup_review_grouped_instant_quotes(
 _address_id uuid, _shops jsonb
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE
 v_user uuid:=auth.uid();
 v_shop jsonb; v_quote public.pickup_instant_quotes%ROWTYPE;
 v_cart jsonb; v_key jsonb; v_price jsonb; v_seller uuid;
 v_sellers uuid[]:=ARRAY[]::uuid[]; v_quotes uuid[]:=ARRAY[]::uuid[];
 v_station public.pickup_stations%ROWTYPE;
 v_rows jsonb:='[]'::jsonb; v_products numeric:=0; v_handling numeric:=0; v_transport numeric:=0;
 v_expiry timestamptz;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND preview_enabled AND confirmation_enabled AND grouped_review_enabled)
 OR NOT EXISTS(SELECT 1 FROM public.pickup_settings WHERE id=true AND quote_requests_enabled)
 THEN RAISE EXCEPTION 'Grouped instant review disabled'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.addresses WHERE id=_address_id AND user_id=v_user)
 THEN RAISE EXCEPTION 'Delivery address unavailable'; END IF;
 IF _shops IS NULL OR jsonb_typeof(_shops)<>'array' THEN RAISE EXCEPTION 'Invalid group'; END IF;
 IF jsonb_array_length(_shops) NOT BETWEEN 2 AND 10 THEN RAISE EXCEPTION 'Select 2 to 10 shops'; END IF;
 FOR v_shop IN SELECT value FROM jsonb_array_elements(_shops) LOOP
  IF jsonb_typeof(v_shop)<>'object' OR v_shop->>'seller_id' IS NULL OR v_shop->>'quote_id' IS NULL
  THEN RAISE EXCEPTION 'Invalid shop selection'; END IF;
  v_seller:=(v_shop->>'seller_id')::uuid;
  IF v_seller=ANY(v_sellers) OR (v_shop->>'quote_id')::uuid=ANY(v_quotes) THEN RAISE EXCEPTION 'Duplicate shop or quotation'; END IF;
  SELECT * INTO v_quote FROM public.pickup_instant_quotes
  WHERE id=(v_shop->>'quote_id')::uuid AND customer_id=v_user AND address_id=_address_id AND seller_id=v_seller AND expires_at>now();
  IF NOT FOUND OR v_quote.cart_items IS NULL THEN RAISE EXCEPTION 'Quotation expired or unavailable'; END IF;
  v_cart:=public.pickup_quote_cart(v_shop->'items');
  v_key:=public.pickup_instant_cart_key(v_cart->'items');
  IF (v_cart->>'seller_id')::uuid IS DISTINCT FROM v_seller OR v_key IS DISTINCT FROM v_quote.cart_items THEN RAISE EXCEPTION 'Cart changed; confirm again'; END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_transport_quotes q WHERE q.customer_id=v_user AND q.station_id=v_quote.station_id
   AND public.pickup_instant_cart_key(q.items)=v_key AND ((q.status='requested' AND q.request_expires_at>now()) OR (q.status='quoted' AND q.quote_expires_at>now())))
  THEN RAISE EXCEPTION 'Active manual quotation exists'; END IF;
  v_price:=public.pickup_preview_instant_price_v2(v_quote.station_id,_address_id,v_key);
  IF v_price->>'available' IS DISTINCT FROM 'true' OR (v_price-'available') IS DISTINCT FROM v_quote.price_snapshot
  THEN RAISE EXCEPTION 'Quotation changed; confirm again'; END IF;
  SELECT * INTO v_station FROM public.pickup_stations WHERE id=v_quote.station_id AND status='approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'Station unavailable'; END IF;
  v_sellers:=array_append(v_sellers,v_seller);v_quotes:=array_append(v_quotes,v_quote.id);
  v_products:=v_products+(v_price->>'product_subtotal')::numeric;
  v_handling:=v_handling+(v_price->>'handling_fee')::numeric;
  v_transport:=v_transport+(v_price->>'transport_fee')::numeric;
  v_expiry:=least(v_expiry,v_quote.expires_at);
  v_rows:=v_rows||jsonb_build_array(jsonb_build_object('seller_id',v_seller,'quote_id',v_quote.id,
   'station_name',v_station.business_name,'station_code',v_station.station_code,'station_town',v_station.town,
   'station_region',v_station.region,'station_address',v_station.physical_address,'expires_at',v_quote.expires_at,'price',v_quote.price_snapshot));
 END LOOP;
 RETURN jsonb_build_object('shops',v_rows,'product_subtotal',v_products,'handling_fee',v_handling,'transport_fee',v_transport,
 'total',v_products+v_handling+v_transport,'expires_at',v_expiry,'payment_enabled',false);
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_review_grouped_instant_quotes(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_review_grouped_instant_quotes(uuid,jsonb) TO authenticated;
UPDATE public.pickup_instant_policy SET grouped_review_enabled=true,updated_at=now()
 WHERE id=true AND preview_enabled AND confirmation_enabled AND bundle_preview_enabled AND NOT enabled;
COMMIT;
SELECT enabled AS instant_checkout_enabled,preview_enabled,confirmation_enabled,bundle_preview_enabled,grouped_review_enabled
 FROM public.pickup_instant_policy WHERE id=true;
