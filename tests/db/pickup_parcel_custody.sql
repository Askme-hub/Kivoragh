-- Run AFTER 0046. This test uses an existing eligible paid order only as
-- a read-only reference. It never alters that order, its payment or items.
-- All new parcel, station, offer and membership rows and policy changes roll back.
BEGIN;
CREATE FUNCTION pg_temp.parcel_actor(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RESET ROLE;
  IF _uid IS NULL THEN
    PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
    EXECUTE 'SET LOCAL ROLE anon';
  ELSE
    PERFORM set_config('request.jwt.claims',json_build_object('sub',_uid,'role','authenticated')::text,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
  END IF;
END $$;
CREATE FUNCTION pg_temp.parcel_expect_error(_sql text,_expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE _sql;
  EXCEPTION WHEN OTHERS THEN
    IF strpos(SQLERRM,_expected)=0 THEN RAISE; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Expected rejection: %',_expected;
END $$;
DO $$
DECLARE
  adm uuid; seller uuid; ord uuid; ord2 uuid; own uuid:=gen_random_uuid(); agent uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  st uuid; l uuid; p uuid; offer uuid; parcel uuid; parcel2 uuid; barcode text; inv jsonb; received jsonb; before_order jsonb; before_items jsonb;
  d jsonb:='{"business_name":"Rollback Parcel Test","contact_phone":"0200000000","region":"Ashanti","district":"Kumasi","town":"Adum","physical_address":"Test address","opening_hours":{"mon":"08:00-18:00"},"operating_days":["mon"],"collection_services":["parcel_collection"],"max_parcel_capacity":1}';
BEGIN
  SELECT user_id INTO adm FROM public.user_roles WHERE role='admin' LIMIT 1;
  IF adm IS NULL THEN RAISE EXCEPTION 'An administrator is required'; END IF;
  SELECT o.id,i.seller_id INTO ord,seller FROM public.orders o JOIN public.order_items i ON i.order_id=o.id
    JOIN public.seller_profiles s ON s.user_id=i.seller_id AND s.status='approved'
    WHERE o.payment_status='paid' AND o.status NOT IN ('cancelled','delivered','completed')
      AND COALESCE(o.refund_status,'none') IN ('none','rejected')
      AND i.fulfillment_status NOT IN ('cancelled','delivered','shipped')
      AND i.seller_id<>adm AND NOT public.has_role(i.seller_id,'admin')
      AND NOT EXISTS(SELECT 1 FROM public.pickup_parcels px WHERE px.order_id=o.id AND px.seller_id=i.seller_id)
    ORDER BY o.created_at DESC LIMIT 1;
  IF ord IS NULL THEN RAISE EXCEPTION 'Test requires an existing paid, unfulfilled order from an approved non-admin seller; no live orders were changed'; END IF;
  SELECT o.id INTO ord2 FROM public.orders o JOIN public.order_items i ON i.order_id=o.id
    WHERE i.seller_id=seller AND o.id<>ord AND o.payment_status='paid' AND o.status NOT IN ('cancelled','delivered','completed')
      AND COALESCE(o.refund_status,'none') IN ('none','rejected') AND i.fulfillment_status NOT IN ('cancelled','delivered','shipped')
      AND NOT EXISTS(SELECT 1 FROM public.pickup_parcels px WHERE px.order_id=o.id AND px.seller_id=seller)
    LIMIT 1;
  SELECT to_jsonb(o) INTO before_order FROM public.orders o WHERE id=ord;
  SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) INTO before_items FROM public.order_items i WHERE i.order_id=ord;
  IF (SELECT parcel_operations_enabled FROM public.pickup_settings WHERE id=true) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Parcel operations must remain disabled before release';
  END IF;
  PERFORM pg_temp.parcel_actor(own);
  st:=public.pickup_save_application(NULL,d);
  PERFORM public.pickup_submit_application(st);
  PERFORM pg_temp.parcel_actor(adm);
  PERFORM public.pickup_admin_review(st,'approve');
  PERFORM public.pickup_set_marketplace_fee_limit(20);
  PERFORM pg_temp.parcel_actor(own);
  l:=public.pickup_publish_listing(st,'0200000001',3,5,8);
  inv:=public.pickup_create_member_invite(st,'Test collection agent','collection_agent');
  PERFORM pg_temp.parcel_actor(agent);
  PERFORM public.pickup_accept_invite(inv->>'invitation_token');
  PERFORM pg_temp.parcel_actor(own);
  PERFORM public.pickup_manage_member((inv->>'member_id')::uuid,'approve');
  PERFORM pg_temp.parcel_actor(seller);
  p:=public.pickup_request_priced_partnership(st,l,NULL);
  SELECT id INTO offer FROM public.pickup_partnership_offers WHERE partnership_id=p;
  PERFORM pg_temp.parcel_actor(own);
  PERFORM public.pickup_respond_to_offer(offer,'accepted');

  -- Trusted checkout creation is not exposed yet. Privileged insert is a test fixture only.
  RESET ROLE;
  PERFORM pg_temp.parcel_expect_error(format('INSERT INTO public.pickup_parcels(order_id,seller_id,station_id,partnership_id,accepted_offer_id,parcel_size,handling_fee) VALUES(%L,%L,%L,%L,%L,''small'',0)',ord,seller,st,p,offer),'Latest accepted fee required');
  INSERT INTO public.pickup_parcels(order_id,seller_id,station_id,partnership_id,accepted_offer_id,parcel_size,handling_fee)
    VALUES(ord,seller,st,p,offer,'small',3) RETURNING id,pickup_parcels.barcode INTO parcel,barcode;
  IF ord2 IS NOT NULL THEN
    INSERT INTO public.pickup_parcels(order_id,seller_id,station_id,partnership_id,accepted_offer_id,parcel_size,handling_fee)
      VALUES(ord2,seller,st,p,offer,'medium',5) RETURNING id INTO parcel2;
  END IF;
  PERFORM pg_temp.parcel_actor(seller);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_dispatch_parcel(%L)',parcel),'Parcel operations are disabled');
  PERFORM pg_temp.parcel_expect_error(format('UPDATE public.pickup_parcels SET status=''dispatched'' WHERE id=%L',parcel),'permission denied');
  PERFORM pg_temp.parcel_expect_error(format('DELETE FROM public.pickup_parcels WHERE id=%L',parcel),'permission denied');
  RESET ROLE;
  UPDATE public.pickup_settings SET parcel_operations_enabled=true WHERE id=true;

  PERFORM pg_temp.parcel_actor(NULL);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_dispatch_parcel(%L)',parcel),'permission denied');
  PERFORM pg_temp.parcel_expect_error('SELECT * FROM public.pickup_parcels','permission denied');
  PERFORM pg_temp.parcel_actor(outsider);
  IF EXISTS(SELECT 1 FROM public.pickup_parcels WHERE id=parcel) THEN RAISE EXCEPTION 'Outsider can read parcel'; END IF;
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_dispatch_parcel(%L)',parcel),'Parcel unavailable');
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_receive_parcel(%L,%L)',st,barcode),'Station operator required');
  PERFORM pg_temp.parcel_actor(agent);
  IF EXISTS(SELECT 1 FROM public.pickup_parcels WHERE id=parcel) THEN RAISE EXCEPTION 'Agent can see commercial parcel row'; END IF;
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_receive_parcel(%L,%L)',st,barcode),'Dispatched parcel unavailable');
  PERFORM pg_temp.parcel_actor(seller);
  IF public.pickup_dispatch_parcel(parcel)<>'dispatched' OR public.pickup_dispatch_parcel(parcel)<>'dispatched' THEN RAISE EXCEPTION 'Dispatch retry failed'; END IF;
  IF parcel2 IS NOT NULL THEN
    PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_dispatch_parcel(%L)',parcel2),'Station parcel capacity reached');
  ELSE
    RAISE NOTICE 'SKIP: capacity rejection requires a second eligible order from the same seller';
  END IF;
  PERFORM pg_temp.parcel_actor(agent);
  received:=public.pickup_receive_parcel(st,barcode);
  IF received->>'status'<>'received' OR received ? 'handling_fee' OR received ? 'order_id' OR received ? 'seller_id' THEN RAISE EXCEPTION 'Invalid safe receipt response'; END IF;
  IF public.pickup_receive_parcel(st,barcode) IS DISTINCT FROM received THEN RAISE EXCEPTION 'Receipt retry changed result'; END IF;
  PERFORM pg_temp.parcel_actor(own);
  IF (SELECT count(*) FROM public.pickup_parcel_events WHERE parcel_id=parcel)<>2 THEN RAISE EXCEPTION 'Missing or duplicate custody events'; END IF;
  IF (SELECT status FROM public.pickup_parcels WHERE id=parcel)<>'received' THEN RAISE EXCEPTION 'Receipt state missing'; END IF;
  PERFORM public.pickup_manage_member((inv->>'member_id')::uuid,'revoke');
  PERFORM pg_temp.parcel_actor(agent);
  PERFORM pg_temp.parcel_expect_error(format('SELECT public.pickup_receive_parcel(%L,%L)',st,barcode),'Station operator required');

  RESET ROLE;
  IF (SELECT to_jsonb(o) FROM public.orders o WHERE id=ord) IS DISTINCT FROM before_order
    OR (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.order_items i WHERE i.order_id=ord) IS DISTINCT FROM before_items THEN
    RAISE EXCEPTION 'Parcel operation altered existing order records';
  END IF;
  PERFORM pg_temp.parcel_expect_error(format('UPDATE public.pickup_parcel_events SET actor_id=%L WHERE parcel_id=%L',outsider,parcel),'immutable');
  RAISE NOTICE 'PASS: release gate, fee snapshot, role isolation, dispatch and receipt retries, custody audit and unchanged order records';
END $$;
ROLLBACK;
