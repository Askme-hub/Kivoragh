BEGIN;

ALTER TABLE public.pickup_instant_policy
ADD COLUMN IF NOT EXISTS confirmation_enabled boolean NOT NULL DEFAULT false;

-- A confirmed price is not a carrier booking, order or payment authorization.
CREATE TABLE IF NOT EXISTS public.pickup_instant_quotes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL,
 seller_id uuid NOT NULL,
 station_id uuid NOT NULL,
 address_id uuid NOT NULL,
 product_id uuid NOT NULL,
 price_snapshot jsonb NOT NULL CHECK (jsonb_typeof(price_snapshot) = 'object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,
 CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS pickup_instant_quotes_customer_time
 ON public.pickup_instant_quotes(customer_id, created_at DESC);
ALTER TABLE public.pickup_instant_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_instant_quotes FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pickup_instant_quote_workspace(
 _station_id uuid, _address_id uuid, _product_id uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_user uuid := auth.uid(); v_enabled boolean; v_quote jsonb;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.addresses WHERE id=_address_id AND user_id=v_user)
 THEN RAISE EXCEPTION 'Delivery address unavailable'; END IF;
 SELECT confirmation_enabled AND preview_enabled INTO v_enabled
 FROM public.pickup_instant_policy WHERE id=true;
 SELECT jsonb_build_object('id',q.id,'expires_at',q.expires_at,'price',q.price_snapshot)
 INTO v_quote FROM public.pickup_instant_quotes q
 WHERE q.customer_id=v_user AND q.station_id=_station_id AND q.address_id=_address_id
 AND q.product_id=_product_id AND q.expires_at>now()
 ORDER BY q.created_at DESC,q.id DESC LIMIT 1;
 RETURN jsonb_build_object('enabled',coalesce(v_enabled,false),'quote',v_quote);
END;
$function$;

CREATE OR REPLACE FUNCTION public.pickup_confirm_instant_quote(
 _station_id uuid, _address_id uuid, _items jsonb, _expected jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
 v_user uuid := auth.uid(); v_cart jsonb; v_seller uuid; v_product uuid;
 v_partnership uuid; v_preview jsonb; v_price jsonb;
 v_quote public.pickup_instant_quotes%ROWTYPE; v_now timestamptz;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _expected IS NULL OR jsonb_typeof(_expected)<>'object'
 THEN RAISE EXCEPTION 'Review the price first'; END IF;
 IF _items IS NULL OR jsonb_typeof(_items)<>'array'
 THEN RAISE EXCEPTION 'Invalid cart'; END IF;
 IF jsonb_array_length(_items)<>1 OR (_items->0->>'qty') IS DISTINCT FROM '1'
 THEN RAISE EXCEPTION 'Manual quotation required'; END IF;
 -- Serialize per-buyer requests, including manual quote submissions.
 PERFORM pg_advisory_xact_lock(hashtextextended('pickup-quote:'||v_user::text,0));
 PERFORM 1 FROM public.pickup_instant_policy WHERE id=true
 AND preview_enabled AND confirmation_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Instant quotations disabled'; END IF;
 PERFORM 1 FROM public.pickup_settings WHERE id=true AND quote_requests_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Quotation service disabled'; END IF;
 v_cart:=public.pickup_quote_cart(_items);
 v_seller:=(v_cart->>'seller_id')::uuid;
 v_product:=(_items->0->>'product_id')::uuid;
 PERFORM 1 FROM public.pickup_stations WHERE id=_station_id AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Station unavailable'; END IF;
 PERFORM 1 FROM public.seller_profiles WHERE user_id=v_seller AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Seller unavailable'; END IF;
 SELECT id INTO v_partnership FROM public.seller_pickup_partnerships
 WHERE seller_id=v_seller AND station_id=_station_id AND status='active' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active partnership required'; END IF;
 PERFORM 1 FROM public.addresses WHERE id=_address_id AND user_id=v_user FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Delivery address unavailable'; END IF;
 PERFORM 1 FROM public.products WHERE id=v_product AND seller_id=v_seller
 AND approval_status='approved' AND stock>=1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Product unavailable'; END IF;
 PERFORM 1 FROM public.pickup_instant_transport_rates WHERE partnership_id=v_partnership
 AND seller_id=v_seller AND enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Instant rates unavailable'; END IF;
 PERFORM 1 FROM public.pickup_instant_product_profiles WHERE product_id=v_product
 AND seller_id=v_seller AND parcel_size IS NOT NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Manual quotation required'; END IF;

 v_preview:=public.pickup_preview_instant_price(_station_id,_address_id,_items);
 IF (v_preview->>'available') IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'Instant price unavailable'; END IF;
 v_price:=v_preview-'available';
 IF v_price IS DISTINCT FROM _expected THEN RAISE EXCEPTION 'Price changed; refresh and review'; END IF;

 v_now:=clock_timestamp();
 IF EXISTS (SELECT 1 FROM public.pickup_transport_quotes q
 WHERE q.customer_id=v_user AND q.station_id=_station_id AND q.items=v_cart->'items'
 AND ((q.status='requested' AND q.request_expires_at>v_now)
 OR (q.status='quoted' AND q.quote_expires_at>v_now)))
 THEN RAISE EXCEPTION 'An active manual quotation exists'; END IF;

 SELECT * INTO v_quote FROM public.pickup_instant_quotes q
 WHERE q.customer_id=v_user AND q.seller_id=v_seller AND q.station_id=_station_id
 AND q.address_id=_address_id AND q.product_id=v_product
 AND q.expires_at>v_now AND q.price_snapshot=v_price
 ORDER BY q.created_at DESC,q.id DESC LIMIT 1;
 IF NOT FOUND THEN
  IF (SELECT count(*) FROM public.pickup_instant_quotes
      WHERE customer_id=v_user AND created_at>v_now-interval '1 hour')>=5
  THEN RAISE EXCEPTION 'Instant quotation limit reached; try later'; END IF;
  INSERT INTO public.pickup_instant_quotes
   (customer_id,seller_id,station_id,address_id,product_id,price_snapshot,created_at,expires_at)
  VALUES(v_user,v_seller,_station_id,_address_id,v_product,v_price,v_now,v_now+interval '15 minutes')
  RETURNING * INTO v_quote;
 END IF;
 RETURN jsonb_build_object('id',v_quote.id,'expires_at',v_quote.expires_at,'price',v_quote.price_snapshot);
END;
$function$;

REVOKE ALL ON FUNCTION public.pickup_instant_quote_workspace(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.pickup_confirm_instant_quote(uuid,uuid,jsonb,jsonb)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_instant_quote_workspace(uuid,uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_confirm_instant_quote(uuid,uuid,jsonb,jsonb) TO authenticated;

UPDATE public.pickup_instant_policy
 SET confirmation_enabled=true,updated_at=now()
 WHERE id=true AND preview_enabled AND NOT enabled;

COMMIT;

SELECT enabled AS instant_checkout_enabled,
 preview_enabled AS instant_price_preview_enabled,
 confirmation_enabled AS instant_quote_confirmation_enabled
 FROM public.pickup_instant_policy WHERE id=true;
