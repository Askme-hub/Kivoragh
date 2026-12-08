-- 0055: checkout availability and account-owned payment recovery read model.
-- No release switch or payment provider changes.
BEGIN;
CREATE OR REPLACE FUNCTION public.pickup_review_quote_checkout(_quote_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_existing uuid; v_enabled boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=auth.uid()) THEN
    RAISE EXCEPTION 'Quote unavailable'; END IF;
  SELECT order_id INTO v_existing FROM public.pickup_order_assignments WHERE quote_id=_quote_id AND customer_id=auth.uid();
  SELECT partner_checkout_enabled AND quote_requests_enabled AND partner_payment_enabled AND parcel_operations_enabled AND collection_verification_enabled AND verification_method='otp' INTO v_enabled FROM public.pickup_settings WHERE id=true;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('enabled',COALESCE(v_enabled,false),'order_id',v_existing,'already_prepared',true);
  END IF;
  RETURN public.pickup_checkout_snapshot(_quote_id,auth.uid())||jsonb_build_object('enabled',COALESCE(v_enabled,false),'already_prepared',false);
END $$;


CREATE OR REPLACE FUNCTION public.pickup_transport_quote_workspace(_side text DEFAULT 'customer',_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_rows jsonb; v_enabled boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _side IS NULL OR _side NOT IN ('customer','seller') OR _offset IS NULL OR _offset NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'Invalid quote filter'; END IF;
  IF _side='seller' AND NOT public.is_approved_seller(auth.uid()) THEN RAISE EXCEPTION 'Approved seller required'; END IF;
  SELECT quote_requests_enabled INTO v_enabled FROM public.pickup_settings WHERE id=true;
  SELECT COALESCE(jsonb_agg(x.data ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) INTO v_rows FROM (
    SELECT q.id,q.created_at,jsonb_build_object('id',q.id,'items',q.items,'station_name',s.business_name,'station_code',s.station_code,
      'station_town',s.town,'station_region',s.region,'seller_shop_name',sp.shop_name,
      'order_id',a.order_id,'status',CASE WHEN a.order_id IS NOT NULL THEN 'ordered' WHEN (q.status='requested' AND q.request_expires_at<=now()) OR (q.status='quoted' AND q.quote_expires_at<=now()) THEN 'expired' ELSE q.status END,
      'created_at',q.created_at,'request_expires_at',q.request_expires_at,'quote_expires_at',q.quote_expires_at,
      'parcel_size',q.parcel_size,'handling_fee',q.handling_fee,'transport_fee',q.transport_fee,
      'delivery_total',q.handling_fee+q.transport_fee,'carrier_name',q.carrier_name,
      'carrier_reference',CASE WHEN _side='seller' THEN q.carrier_reference ELSE NULL END) AS data
    FROM public.pickup_transport_quotes q JOIN public.pickup_stations s ON s.id=q.station_id
    LEFT JOIN public.seller_profiles sp ON sp.user_id=q.seller_id
    LEFT JOIN public.pickup_order_assignments a ON a.quote_id=q.id
    WHERE (_side='customer' AND q.customer_id=auth.uid()) OR (_side='seller' AND q.seller_id=auth.uid())
    ORDER BY q.created_at DESC,q.id DESC LIMIT 25 OFFSET _offset
  ) x;
  RETURN jsonb_build_object('enabled',COALESCE(v_enabled,false),'quotes',v_rows);
END $$;


-- Ordinary orders return partner=false; only the order owner can query.
CREATE FUNCTION public.pickup_customer_payment_workspace(_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.orders WHERE id=_order_id AND user_id=auth.uid()) THEN
    RAISE EXCEPTION 'Order unavailable';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE order_id=_order_id AND customer_id=auth.uid()) THEN
    RETURN jsonb_build_object('partner',false);
  END IF;
  RETURN public.pickup_provider_recovery(_order_id)||jsonb_build_object('partner',true);
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_customer_payment_workspace(uuid),public.pickup_review_quote_checkout(uuid),public.pickup_transport_quote_workspace(text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_customer_payment_workspace(uuid),public.pickup_review_quote_checkout(uuid),public.pickup_transport_quote_workspace(text,integer) TO authenticated;
COMMIT;
