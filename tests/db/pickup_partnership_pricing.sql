-- Run as a privileged SQL editor AFTER applying 0042. Roll back ALL fixture rows.
BEGIN;
CREATE FUNCTION pg_temp.pricing_actor(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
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
CREATE FUNCTION pg_temp.pricing_expect_error(_sql text,_expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE _sql;
  EXCEPTION WHEN OTHERS THEN
    IF strpos(SQLERRM,_expected)=0 THEN RAISE; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Expected rejection: %',_expected;
END $$;

DO $$
DECLARE
  adm uuid; seller uuid; owner_id uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid();
  st uuid; l1 uuid; l2 uuid; p uuid; o1 uuid; o2 uuid; o3 uuid; o4 uuid; o5 uuid;
  n integer; fee numeric;
  data jsonb:='{"business_name":"Rollback Pricing Test","contact_phone":"0200000000","region":"Ashanti","district":"Kumasi","town":"Adum","physical_address":"Test address","opening_hours":{"mon":"08:00-18:00"},"operating_days":["mon"],"collection_services":["parcel_collection","cod_collection","returns_dropoff"]}';
BEGIN
  SELECT user_id INTO adm FROM public.user_roles WHERE role='admin' LIMIT 1;
  SELECT user_id INTO seller FROM public.seller_profiles WHERE status='approved' AND user_id<>adm AND NOT public.has_role(user_id,'admin') LIMIT 1;
  IF adm IS NULL OR seller IS NULL THEN RAISE EXCEPTION 'Test requires an admin and a separate approved seller'; END IF;

  PERFORM pg_temp.pricing_actor(owner_id);
  st:=public.pickup_save_application(NULL,data);
  PERFORM public.pickup_submit_application(st);
  PERFORM pg_temp.pricing_actor(adm);
  PERFORM public.pickup_admin_review(st,'approve');
  PERFORM public.pickup_set_marketplace_fee_limit(20);

  PERFORM pg_temp.pricing_actor(owner_id);
  l1:=public.pickup_publish_listing(st,'0200000001',3,5,8,2,3);
  l2:=public.pickup_publish_listing(st,'0200000001',4,6,9,2,3);

  PERFORM pg_temp.pricing_actor(NULL);
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_request_priced_partnership(%L::uuid,%L::uuid)',st,l2),'permission denied');
  PERFORM pg_temp.pricing_expect_error('SELECT * FROM public.pickup_partnership_offers','permission denied');

  PERFORM pg_temp.pricing_actor(seller);
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_request_partnership(%L::uuid,NULL)',st),'permission denied');
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_request_priced_partnership(%L::uuid,%L::uuid)',st,l1),'Listing changed or unavailable');
  p:=public.pickup_request_priced_partnership(st,l2,'Listed rates');
  SELECT id INTO o1 FROM public.pickup_partnership_offers WHERE partnership_id=p AND version_number=1;
  IF o1 IS NULL OR NOT EXISTS(SELECT 1 FROM public.pickup_partnership_offers WHERE id=o1 AND small_parcel_fee=4 AND listing_id=l2) THEN
    RAISE EXCEPTION 'Initial rates were not copied from exact listing';
  END IF;
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_request_priced_partnership(%L::uuid,%L::uuid)',st,l2),'An open partnership already exists');
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_respond_to_offer(%L::uuid,''accepted'')',o1),'Only the other party');
  PERFORM pg_temp.pricing_expect_error(format('UPDATE public.pickup_partnership_offers SET small_parcel_fee=0 WHERE id=%L::uuid',o1),'permission denied');

  PERFORM pg_temp.pricing_actor(stranger);
  SELECT count(*) INTO n FROM public.pickup_partnership_offers WHERE partnership_id=p;
  IF n<>0 THEN RAISE EXCEPTION 'Unrelated user can read offers'; END IF;
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_respond_to_offer(%L::uuid,''accepted'')',o1),'Partnership pricing access denied');

  PERFORM pg_temp.pricing_actor(adm);
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_decide_partnership(%L::uuid,''accept'',NULL)',p),'Mutually accepted pickup rates required');
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_respond_to_offer(%L::uuid,''accepted'')',o1),'Partnership pricing access denied');

  PERFORM pg_temp.pricing_actor(owner_id);
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_propose_partnership_rates(%L::uuid,%L::uuid,21,6,9)',p,o1),'Fees must be valid');
  o2:=public.pickup_propose_partnership_rates(p,o1,3.5,5.5,8.5,2,3,'Counteroffer');
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_respond_to_offer(%L::uuid,''accepted'')',o1),'Offer changed');
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_respond_to_offer(%L::uuid,''accepted'')',o2),'Only the other party');

  PERFORM pg_temp.pricing_actor(seller);
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_propose_partnership_rates(%L::uuid,%L::uuid,4,6,9)',p,o1),'Offer changed');
  IF public.pickup_respond_to_offer(o2,'accepted')<>'accepted' THEN RAISE EXCEPTION 'Mutual acceptance failed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.seller_pickup_partnerships WHERE id=p AND status='active') THEN RAISE EXCEPTION 'Partnership not activated'; END IF;
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_respond_to_offer(%L::uuid,''accepted'')',o2),'Offer already decided');

  PERFORM pg_temp.pricing_actor(owner_id);
  PERFORM public.pickup_publish_listing(st,'0200000001',10,12,15);
  o3:=public.pickup_propose_partnership_rates(p,o2,7,9,12);
  PERFORM pg_temp.pricing_actor(seller);
  SELECT o.small_parcel_fee INTO fee FROM public.pickup_partnership_offers o
    JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id
    WHERE o.partnership_id=p AND d.decision='accepted' ORDER BY o.version_number DESC LIMIT 1;
  IF fee IS DISTINCT FROM 3.5::numeric THEN RAISE EXCEPTION 'Advertised price or pending offer changed agreed price'; END IF;
  PERFORM public.pickup_respond_to_offer(o3,'declined');

  PERFORM pg_temp.pricing_actor(owner_id);
  o4:=public.pickup_propose_partnership_rates(p,o3,5,7,10);
  PERFORM pg_temp.pricing_actor(adm);
  PERFORM public.pickup_admin_review(st,'suspend','Pricing test suspension');
  PERFORM pg_temp.pricing_actor(seller);
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_respond_to_offer(%L::uuid,''accepted'')',o4),'Station is not available');

  PERFORM pg_temp.pricing_actor(adm);
  PERFORM public.pickup_admin_review(st,'reactivate');
  PERFORM pg_temp.pricing_actor(owner_id);
  PERFORM public.pickup_decide_partnership(p,'resume');
  PERFORM pg_temp.pricing_actor(seller);
  PERFORM pg_temp.pricing_expect_error(format('SELECT public.pickup_respond_to_offer(%L::uuid,''accepted'')',o4),'Offer expired after suspension');
  o5:=public.pickup_propose_partnership_rates(p,o4,4,6,9);
  PERFORM pg_temp.pricing_actor(owner_id);
  PERFORM public.pickup_respond_to_offer(o5,'accepted');
  SELECT o.small_parcel_fee INTO fee FROM public.pickup_partnership_offers o
    JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id
    WHERE o.partnership_id=p AND d.decision='accepted' ORDER BY o.version_number DESC LIMIT 1;
  IF fee IS DISTINCT FROM 4::numeric THEN RAISE EXCEPTION 'New mutually agreed rates not recorded'; END IF;

  RESET ROLE;
  PERFORM pg_temp.pricing_expect_error(format('UPDATE public.pickup_partnership_offers SET small_parcel_fee=0 WHERE id=%L::uuid',o2),'immutable');
  PERFORM pg_temp.pricing_expect_error(format('DELETE FROM public.pickup_partnership_offer_decisions WHERE offer_id=%L::uuid',o2),'immutable');
  RAISE NOTICE 'PASS: phase 2B exact listing, legacy bypass, party isolation, mutual consent, revisions, suspension and immutable history';
END $$;
ROLLBACK;
