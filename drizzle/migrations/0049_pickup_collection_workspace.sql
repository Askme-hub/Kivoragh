-- Phase 4D: project handover proof in the station, seller and customer views.
-- No changes to order/payment/escrow state or release gates.
BEGIN;
CREATE OR REPLACE FUNCTION public.pickup_parcel_workspace(
  _station_id uuid DEFAULT NULL,
  _status text DEFAULT NULL,
  _query text DEFAULT NULL,
  _offset integer DEFAULT 0
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_enabled boolean; v_collection boolean; v_rows jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _station_id IS NULL THEN
    IF NOT public.is_approved_seller(auth.uid()) THEN RAISE EXCEPTION 'Approved seller required'; END IF;
  ELSIF NOT public.is_pickup_operator(_station_id) THEN
    RAISE EXCEPTION 'Station operator required';
  END IF;
  IF (_status IS NOT NULL AND _status NOT IN ('prepared','dispatched','received','collected'))
     OR _offset IS NULL OR _offset NOT BETWEEN 0 AND 10000
     OR char_length(COALESCE(_query,''))>40 THEN
    RAISE EXCEPTION 'Invalid parcel filter';
  END IF;
  SELECT parcel_operations_enabled,parcel_operations_enabled AND collection_verification_enabled AND verification_method='otp' INTO v_enabled,v_collection FROM public.pickup_settings WHERE id=true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pickup settings unavailable'; END IF;
  SELECT COALESCE(jsonb_agg(r.data ORDER BY r.created_at DESC,r.id DESC),'[]'::jsonb) INTO v_rows
  FROM (
    SELECT p.id,p.created_at,
      CASE WHEN _station_id IS NULL THEN
        jsonb_build_object('id',p.id,'barcode',p.barcode,'status',CASE WHEN c.parcel_id IS NOT NULL THEN 'collected' ELSE p.status END,'collected_at',c.collected_at,
          'created_at',p.created_at,'dispatched_at',p.dispatched_at,'received_at',p.received_at,
          'parcel_size',p.parcel_size,'handling_fee',p.handling_fee,
          'order_number',o.order_number,'station_name',s.business_name,'station_code',s.station_code,
          'station_address',s.physical_address,'station_town',s.town,'station_region',s.region)
      ELSE
        jsonb_build_object('id',p.id,'barcode',p.barcode,'status',CASE WHEN c.parcel_id IS NOT NULL THEN 'collected' ELSE p.status END,'collected_at',c.collected_at,
          'created_at',p.created_at,'dispatched_at',p.dispatched_at,'received_at',p.received_at,
          'parcel_size',p.parcel_size)
      END AS data
    FROM public.pickup_parcels p
    JOIN public.orders o ON o.id=p.order_id
    JOIN public.pickup_stations s ON s.id=p.station_id
    LEFT JOIN public.pickup_collection_proofs c ON c.parcel_id=p.id
    WHERE ((_station_id IS NULL AND p.seller_id=auth.uid())
       OR (_station_id IS NOT NULL AND p.station_id=_station_id AND p.status IN ('dispatched','received')))
      AND (_status IS NULL OR (CASE WHEN c.parcel_id IS NOT NULL THEN 'collected' ELSE p.status END)=_status)
      AND (COALESCE(trim(_query),'')='' OR strpos(lower(p.barcode),lower(trim(_query)))>0
        OR (_station_id IS NULL AND strpos(lower(o.order_number),lower(trim(_query)))>0))
    ORDER BY p.created_at DESC,p.id DESC
    LIMIT 25 OFFSET _offset
  ) r;
  RETURN jsonb_build_object('enabled',v_enabled,'collection_enabled',v_collection,'parcels',v_rows);
END $$;
CREATE OR REPLACE FUNCTION public.pickup_customer_collection(_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_enabled boolean; v_rows jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.orders WHERE id=_order_id AND user_id=auth.uid()) THEN
    RAISE EXCEPTION 'Order unavailable';
  END IF;
  SELECT parcel_operations_enabled AND collection_verification_enabled AND verification_method='otp'
    INTO v_enabled FROM public.pickup_settings WHERE id=true;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('parcel_id',p.id,'barcode',p.barcode,'status',CASE WHEN c.parcel_id IS NOT NULL THEN 'collected' ELSE p.status END,
    'station_name',s.business_name,'station_code',s.station_code,'station_address',s.physical_address,
    'station_town',s.town,'station_region',s.region,'received_at',p.received_at,'collected_at',c.collected_at,
    'code_available',COALESCE(v_enabled,false) AND p.status='received' AND c.parcel_id IS NULL AND s.status='approved'
      AND o.payment_status='paid' AND o.payment_method<>'cod' AND o.status NOT IN ('cancelled','delivered','completed')
      AND o.refund_status IN ('none','rejected') AND p.seller_id<>auth.uid() AND NOT public.is_pickup_member(s.id))
    ORDER BY p.created_at,p.id),'[]'::jsonb) INTO v_rows
    FROM public.pickup_parcels p JOIN public.pickup_stations s ON s.id=p.station_id
    JOIN public.orders o ON o.id=p.order_id LEFT JOIN public.pickup_collection_proofs c ON c.parcel_id=p.id
    WHERE p.order_id=_order_id;
  RETURN jsonb_build_object('enabled',COALESCE(v_enabled,false),'parcels',v_rows);
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_parcel_workspace(uuid,text,text,integer),public.pickup_customer_collection(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_parcel_workspace(uuid,text,text,integer),public.pickup_customer_collection(uuid) TO authenticated;
COMMIT;
