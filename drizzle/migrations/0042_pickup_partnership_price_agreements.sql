-- Phase 2B: mutual partnership pricing; never use advertised rates as agreed rates.
-- Run this migration as ONE transaction. Stop if older unpriced live partnerships exist.
LOCK TABLE public.seller_pickup_partnerships IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.seller_pickup_partnerships WHERE status IN ('requested','active','suspended')) THEN
    RAISE EXCEPTION 'Open unpriced pickup partnerships exist; review them before migration 0042';
  END IF;
END $$;

CREATE TABLE public.pickup_partnership_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partnership_id uuid NOT NULL REFERENCES public.seller_pickup_partnerships(id) ON DELETE RESTRICT,
  version_number integer NOT NULL CHECK (version_number > 0),
  listing_id uuid REFERENCES public.pickup_station_listing_versions(id) ON DELETE RESTRICT,
  suspension_count bigint NOT NULL CHECK (suspension_count >= 0),
  proposed_by uuid NOT NULL,
  proposer_side text NOT NULL CHECK (proposer_side IN ('seller','station')),
  small_parcel_fee numeric(10,2) NOT NULL CHECK (small_parcel_fee BETWEEN 0 AND 1000),
  medium_parcel_fee numeric(10,2) NOT NULL CHECK (medium_parcel_fee BETWEEN 0 AND 1000),
  large_parcel_fee numeric(10,2) NOT NULL CHECK (large_parcel_fee BETWEEN 0 AND 1000),
  cod_extra_fee numeric(10,2) CHECK (cod_extra_fee BETWEEN 0 AND 1000),
  return_fee numeric(10,2) CHECK (return_fee BETWEEN 0 AND 1000),
  note text CHECK (char_length(note)<=500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (partnership_id, version_number)
);
CREATE TABLE public.pickup_partnership_offer_decisions (
  offer_id uuid PRIMARY KEY REFERENCES public.pickup_partnership_offers(id) ON DELETE RESTRICT,
  decision text NOT NULL CHECK (decision IN ('accepted','declined')),
  decided_by uuid NOT NULL,
  decider_side text NOT NULL CHECK (decider_side IN ('seller','station')),
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE public.pickup_partnership_offers IS
  'Immutable GHS handling fee offers; latest mutually accepted version is the agreed schedule. No transport price or checkout authorization.';
ALTER TABLE public.pickup_partnership_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_partnership_offer_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_partnership_offers,public.pickup_partnership_offer_decisions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.pickup_partnership_offers,public.pickup_partnership_offer_decisions TO authenticated;
GRANT SELECT ON public.pickup_partnership_offers,public.pickup_partnership_offer_decisions TO service_role;
CREATE POLICY "parties and admins read offers" ON public.pickup_partnership_offers FOR SELECT TO authenticated USING (
  EXISTS(SELECT 1 FROM public.seller_pickup_partnerships p WHERE p.id=partnership_id
    AND (p.seller_id=auth.uid() OR public.is_pickup_member(p.station_id,ARRAY['owner','manager']) OR public.has_role(auth.uid(),'admin')))
);
CREATE POLICY "parties and admins read decisions" ON public.pickup_partnership_offer_decisions FOR SELECT TO authenticated USING (
  EXISTS(SELECT 1 FROM public.pickup_partnership_offers o WHERE o.id=offer_id)
);
CREATE TRIGGER pickup_offer_no_update_delete BEFORE UPDATE OR DELETE ON public.pickup_partnership_offers
  FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_offer_no_truncate BEFORE TRUNCATE ON public.pickup_partnership_offers
  FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_decision_no_update_delete BEFORE UPDATE OR DELETE ON public.pickup_partnership_offer_decisions
  FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_decision_no_truncate BEFORE TRUNCATE ON public.pickup_partnership_offer_decisions
  FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();

-- Internal helpers. Caller RPCs acquire station lock first, then seller, then partnership.
CREATE FUNCTION public.pickup_pricing_party(_seller uuid,_station uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF auth.uid()=_seller AND public.is_approved_seller(auth.uid()) THEN RETURN 'seller'; END IF;
  IF auth.uid()<>_seller AND public.is_pickup_operator(_station,ARRAY['owner','manager']) THEN RETURN 'station'; END IF;
  RAISE EXCEPTION 'Partnership pricing access denied';
END $$;

CREATE FUNCTION public.pickup_validate_partnership_rates(
  _station uuid,_small numeric,_medium numeric,_large numeric,_cod numeric,_return numeric
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_max numeric; v_services text[];
BEGIN
  SELECT collection_services INTO v_services FROM public.pickup_stations WHERE id=_station AND status='approved';
  IF NOT FOUND OR NOT ('parcel_collection'=ANY(v_services)) THEN RAISE EXCEPTION 'Station not available for collection'; END IF;
  SELECT marketplace_max_fee INTO v_max FROM public.pickup_settings WHERE id=true FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pickup settings unavailable'; END IF;
  IF _small IS NULL OR _medium IS NULL OR _large IS NULL OR EXISTS (
    SELECT 1 FROM unnest(ARRAY[_small,_medium,_large,_cod,_return]) f(amount)
    WHERE amount IS NOT NULL AND (amount<0 OR amount>v_max OR amount<>round(amount,2))
  ) THEN RAISE EXCEPTION 'Fees must be valid GHS amounts within the administrator limit'; END IF;
  IF _cod IS NOT NULL AND NOT ('cod_collection'=ANY(v_services)) THEN RAISE EXCEPTION 'COD service not registered'; END IF;
  IF _return IS NOT NULL AND NOT ('returns_dropoff'=ANY(v_services)) THEN RAISE EXCEPTION 'Return service not registered'; END IF;
END $$;

-- The old unpriced request RPC must not be usable for new partnerships.
REVOKE EXECUTE ON FUNCTION public.pickup_request_partnership(uuid,text) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.pickup_request_priced_partnership(_station_id uuid,_listing_id uuid,_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_station public.pickup_stations%ROWTYPE;
  v_listing public.pickup_station_listing_versions%ROWTYPE;
  v_partnership uuid; v_suspensions bigint; v_seller uuid:=auth.uid();
BEGIN
  IF v_seller IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO v_station FROM public.pickup_stations WHERE id=_station_id FOR UPDATE;
  IF NOT FOUND OR v_station.status<>'approved' THEN RAISE EXCEPTION 'Station is not available'; END IF;
  PERFORM 1 FROM public.seller_profiles WHERE user_id=v_seller AND status='approved' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Approved seller required'; END IF;
  IF v_station.owner_user_id=v_seller OR public.is_pickup_member(_station_id) THEN
    RAISE EXCEPTION 'Cannot partner with your own station';
  END IF;
  SELECT * INTO v_listing FROM public.pickup_station_listing_versions
    WHERE station_id=_station_id ORDER BY version_number DESC LIMIT 1;
  SELECT count(*) INTO v_suspensions FROM public.pickup_station_admin_log WHERE station_id=_station_id AND action='suspend';
  IF v_listing.id IS NULL OR v_listing.id IS DISTINCT FROM _listing_id OR NOT v_listing.accepting_partnerships
     OR v_listing.suspension_count<>v_suspensions THEN RAISE EXCEPTION 'Listing changed or unavailable; refresh rates'; END IF;
  IF char_length(_note)>500 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  PERFORM public.pickup_validate_partnership_rates(_station_id,v_listing.small_parcel_fee,v_listing.medium_parcel_fee,
    v_listing.large_parcel_fee,v_listing.cod_extra_fee,v_listing.return_fee);
  IF EXISTS(SELECT 1 FROM public.seller_pickup_partnerships WHERE seller_id=v_seller AND station_id=_station_id AND status IN ('requested','active','suspended')) THEN
    RAISE EXCEPTION 'An open partnership already exists';
  END IF;
  INSERT INTO public.seller_pickup_partnerships(seller_id,station_id,requested_by,note)
    VALUES(v_seller,_station_id,v_seller,_note) RETURNING id INTO v_partnership;
  INSERT INTO public.pickup_partnership_offers(
    partnership_id,version_number,listing_id,suspension_count,proposed_by,proposer_side,
    small_parcel_fee,medium_parcel_fee,large_parcel_fee,cod_extra_fee,return_fee,note
  ) VALUES(v_partnership,1,v_listing.id,v_suspensions,v_seller,'seller',
    v_listing.small_parcel_fee,v_listing.medium_parcel_fee,v_listing.large_parcel_fee,
    v_listing.cod_extra_fee,v_listing.return_fee,_note);
  RETURN v_partnership;
END $$;

CREATE FUNCTION public.pickup_propose_partnership_rates(
  _partnership_id uuid,_expected_offer_id uuid,
  _small_fee numeric,_medium_fee numeric,_large_fee numeric,
  _cod_extra_fee numeric DEFAULT NULL,_return_fee numeric DEFAULT NULL,_note text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_p public.seller_pickup_partnerships%ROWTYPE; v_station uuid; v_seller uuid;
  v_latest public.pickup_partnership_offers%ROWTYPE; v_side text; v_count bigint; v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT station_id,seller_id INTO v_station,v_seller FROM public.seller_pickup_partnerships WHERE id=_partnership_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Partnership unavailable'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=v_station AND status='approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station is not available'; END IF;
  PERFORM 1 FROM public.seller_profiles WHERE user_id=v_seller AND status='approved' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Seller is not currently approved'; END IF;
  SELECT * INTO v_p FROM public.seller_pickup_partnerships WHERE id=_partnership_id FOR UPDATE;
  IF NOT FOUND OR v_p.status NOT IN ('requested','active') THEN RAISE EXCEPTION 'Partnership is not open for pricing'; END IF;
  v_side:=public.pickup_pricing_party(v_seller,v_station);
  SELECT * INTO v_latest FROM public.pickup_partnership_offers WHERE partnership_id=_partnership_id ORDER BY version_number DESC LIMIT 1;
  IF v_latest.id IS NULL OR v_latest.id IS DISTINCT FROM _expected_offer_id THEN RAISE EXCEPTION 'Offer changed; refresh rates'; END IF;
  IF char_length(_note)>500 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  PERFORM public.pickup_validate_partnership_rates(v_station,_small_fee,_medium_fee,_large_fee,_cod_extra_fee,_return_fee);
  SELECT count(*) INTO v_count FROM public.pickup_station_admin_log WHERE station_id=v_station AND action='suspend';
  INSERT INTO public.pickup_partnership_offers(
    partnership_id,version_number,suspension_count,proposed_by,proposer_side,
    small_parcel_fee,medium_parcel_fee,large_parcel_fee,cod_extra_fee,return_fee,note
  ) VALUES(_partnership_id,v_latest.version_number+1,v_count,auth.uid(),v_side,
    _small_fee,_medium_fee,_large_fee,_cod_extra_fee,_return_fee,_note) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Only a version with a recorded mutual acceptance can activate a partnership.
CREATE FUNCTION public.guard_pickup_priced_activation() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.status='active' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status) AND NOT EXISTS(
    SELECT 1 FROM public.pickup_partnership_offers o
    JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id
    WHERE o.partnership_id=NEW.id AND d.decision='accepted'
      AND d.decider_side<>o.proposer_side AND d.decided_by<>o.proposed_by
  ) THEN RAISE EXCEPTION 'Mutually accepted pickup rates required'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pickup_priced_activation BEFORE INSERT OR UPDATE ON public.seller_pickup_partnerships
  FOR EACH ROW EXECUTE FUNCTION public.guard_pickup_priced_activation();

CREATE FUNCTION public.pickup_respond_to_offer(_offer_id uuid,_decision text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_offer public.pickup_partnership_offers%ROWTYPE;
  v_p public.seller_pickup_partnerships%ROWTYPE;
  v_station uuid; v_seller uuid; v_partnership uuid; v_latest uuid; v_side text; v_count bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _decision IS NULL OR _decision NOT IN ('accepted','declined') THEN RAISE EXCEPTION 'Invalid offer decision'; END IF;
  SELECT p.station_id,p.seller_id,p.id INTO v_station,v_seller,v_partnership
    FROM public.pickup_partnership_offers o JOIN public.seller_pickup_partnerships p ON p.id=o.partnership_id WHERE o.id=_offer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer unavailable'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=v_station AND status='approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station is not available'; END IF;
  PERFORM 1 FROM public.seller_profiles WHERE user_id=v_seller AND status='approved' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Seller is not currently approved'; END IF;
  SELECT * INTO v_p FROM public.seller_pickup_partnerships WHERE id=v_partnership FOR UPDATE;
  IF NOT FOUND OR v_p.status NOT IN ('requested','active') THEN RAISE EXCEPTION 'Partnership is not open for pricing'; END IF;
  v_side:=public.pickup_pricing_party(v_seller,v_station);
  SELECT * INTO v_offer FROM public.pickup_partnership_offers WHERE id=_offer_id;
  SELECT id INTO v_latest FROM public.pickup_partnership_offers WHERE partnership_id=v_partnership ORDER BY version_number DESC LIMIT 1;
  IF v_latest IS DISTINCT FROM _offer_id THEN RAISE EXCEPTION 'Offer changed; refresh rates'; END IF;
  IF v_side=v_offer.proposer_side OR auth.uid()=v_offer.proposed_by THEN RAISE EXCEPTION 'Only the other party can respond'; END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_partnership_offer_decisions WHERE offer_id=_offer_id) THEN RAISE EXCEPTION 'Offer already decided'; END IF;
  SELECT count(*) INTO v_count FROM public.pickup_station_admin_log WHERE station_id=v_station AND action='suspend';
  IF v_count<>v_offer.suspension_count THEN RAISE EXCEPTION 'Offer expired after suspension; propose new rates'; END IF;
  IF _decision='accepted' THEN
    PERFORM public.pickup_validate_partnership_rates(v_station,v_offer.small_parcel_fee,v_offer.medium_parcel_fee,
      v_offer.large_parcel_fee,v_offer.cod_extra_fee,v_offer.return_fee);
  END IF;
  INSERT INTO public.pickup_partnership_offer_decisions(offer_id,decision,decided_by,decider_side)
    VALUES(_offer_id,_decision,auth.uid(),v_side);
  IF _decision='accepted' AND v_p.status='requested' THEN
    UPDATE public.seller_pickup_partnerships SET status='active',decided_by=auth.uid(),decided_at=now() WHERE id=v_partnership;
  END IF;
  RETURN _decision;
END $$;

REVOKE EXECUTE ON FUNCTION public.pickup_pricing_party(uuid,uuid),
  public.pickup_validate_partnership_rates(uuid,numeric,numeric,numeric,numeric,numeric),
  public.guard_pickup_priced_activation() FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.pickup_request_priced_partnership(uuid,uuid,text),
  public.pickup_propose_partnership_rates(uuid,uuid,numeric,numeric,numeric,numeric,numeric,text),
  public.pickup_respond_to_offer(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pickup_request_priced_partnership(uuid,uuid,text),
  public.pickup_propose_partnership_rates(uuid,uuid,numeric,numeric,numeric,numeric,numeric,text),
  public.pickup_respond_to_offer(uuid,text) TO authenticated;
