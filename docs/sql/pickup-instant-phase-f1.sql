-- Phase F1: align instant pricing with the existing checkout price authority.
-- No commercial records are created, and no activation flags are changed.
BEGIN;
DO $guard$
BEGIN
 IF to_regclass('public.storefront_product_prices') IS NULL THEN
 RAISE EXCEPTION 'Storefront price authority unavailable';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled) THEN
 RAISE EXCEPTION 'Instant checkout must remain disabled during this migration';
 END IF;
END
$guard$;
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
 FROM jsonb_array_elements(v_key) i
 JOIN public.storefront_product_prices p ON p.id=(i.value->>'product_id')::uuid
 WHERE p.seller_id=v_seller AND p.approval_status='approved' AND p.stock>=(i.value->>'qty')::integer
 AND p.price>=0 AND p.price<>'NaN'::numeric AND p.price=round(p.price,2)
 AND p.regular_price IS NOT NULL AND p.regular_price<>'NaN'::numeric
 AND p.regular_price>=p.price
 AND ((p.price_status='regular' AND p.price=p.regular_price)
 OR (p.price_status='promotion' AND p.price<p.regular_price
 AND p.promotion_ends_at IS NOT NULL AND p.promotion_ends_at>clock_timestamp()));
 IF v_prices IS NULL OR jsonb_array_length(v_prices)<>jsonb_array_length(v_key) THEN RAISE EXCEPTION 'Product unavailable'; END IF;
 v_transport:=CASE v_size WHEN 'small' THEN v_rates.small_fee WHEN 'medium' THEN v_rates.medium_fee WHEN 'large' THEN v_rates.large_fee END;
 v_handling:=CASE v_size WHEN 'small' THEN (v_station->>'small_fee')::numeric WHEN 'medium' THEN (v_station->>'medium_fee')::numeric WHEN 'large' THEN (v_station->>'large_fee')::numeric END;
 IF v_transport IS NULL OR v_handling IS NULL OR v_transport<0 OR v_handling<0 THEN RETURN jsonb_build_object('available',false,'reason','pricing_unavailable'); END IF;
 IF v_subtotal+v_transport+v_handling<=0 OR v_subtotal+v_transport+v_handling>1000000000 THEN RAISE EXCEPTION 'Invalid checkout total'; END IF;
 RETURN jsonb_build_object('available',true,'parcel_size',v_size,'product_subtotal',v_subtotal,'transport_fee',v_transport,'handling_fee',v_handling,'delivery_total',v_transport+v_handling,'total',v_subtotal+v_transport+v_handling,'item_prices',v_prices,'bundle_id',v_bundle);
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_preview_instant_price_v2(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_preview_instant_price_v2(uuid,uuid,jsonb) TO authenticated;


-- Retire old single-item confirmation entry point; v2 supports single and combined parcels.
-- Existing v1 saved records remain untouched and non-payable.
REVOKE EXECUTE ON FUNCTION public.pickup_confirm_instant_quote(uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.pickup_preview_instant_price(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
COMMIT;

-- Return the exact live contracts needed for the atomic bridge.
-- No customer records, tokens, or payment credentials are queried.
SELECT p.proname AS function_name,pg_get_function_identity_arguments(p.oid) AS arguments,pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prokind='f'
AND p.proname IN (
 'create_grouped_pickup_checkout',
 'pickup_checkout_snapshot',
 'pickup_prepare_quoted_order',
 'pickup_submit_transport_claim',
 'pickup_transport_reimbursement_eligible',
 'pickup_admin_decide_transport_claim',
 'pickup_post_station_earning',
 'pickup_station_earning_eligible',
 'pickup_seller_release_eligible'
)
ORDER BY p.proname,arguments;
