-- Phase 4C: account-bound collection code and immutable handover proof.
-- No SMS, order completion, escrow release, payout or capacity release in this stage.
-- Both release gates remain disabled until checkout and final settlement are safe.
BEGIN;
ALTER TABLE public.pickup_settings ADD COLUMN collection_verification_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE public.pickup_collection_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parcel_id uuid NOT NULL REFERENCES public.pickup_parcels(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL,
  salt uuid NOT NULL DEFAULT gen_random_uuid(),
  code_hash bytea NOT NULL CHECK(octet_length(code_hash)=32),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  revoked_at timestamptz,
  consumed_at timestamptz,
  CHECK(expires_at>issued_at),
  CHECK(revoked_at IS NULL OR consumed_at IS NULL)
);
CREATE INDEX pickup_collection_challenges_parcel_idx ON public.pickup_collection_challenges(parcel_id,issued_at DESC);
CREATE UNIQUE INDEX pickup_collection_one_current ON public.pickup_collection_challenges(parcel_id)
  WHERE revoked_at IS NULL AND consumed_at IS NULL;
CREATE TABLE public.pickup_collection_proofs (
  parcel_id uuid PRIMARY KEY REFERENCES public.pickup_parcels(id) ON DELETE RESTRICT,
  challenge_id uuid NOT NULL UNIQUE REFERENCES public.pickup_collection_challenges(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL,
  collected_by uuid NOT NULL,
  collected_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.pickup_collection_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_collection_proofs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_collection_challenges,public.pickup_collection_proofs FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER pickup_collection_proof_immutable BEFORE UPDATE OR DELETE ON public.pickup_collection_proofs
  FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_collection_proof_no_truncate BEFORE TRUNCATE ON public.pickup_collection_proofs
  FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();

-- Internal helper: check both flags and fail closed for ID+OTP until ID review exists.
CREATE FUNCTION public.pickup_collection_check_policy()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_cfg public.pickup_settings%ROWTYPE;
BEGIN
  SELECT * INTO v_cfg FROM public.pickup_settings WHERE id=true FOR SHARE;
  IF NOT FOUND OR NOT v_cfg.parcel_operations_enabled OR NOT v_cfg.collection_verification_enabled THEN
    RAISE EXCEPTION 'Collection verification is disabled';
  END IF;
  IF v_cfg.verification_method<>'otp' THEN RAISE EXCEPTION 'Configured verification method is not supported yet'; END IF;
END $$;

-- Only the authenticated order owner receives the one-time code.
-- An in-account code is not SMS or independent identity verification.
CREATE FUNCTION public.pickup_issue_collection_code(_parcel_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_p public.pickup_parcels%ROWTYPE; v_o public.orders%ROWTYPE;
  v_salt uuid:=gen_random_uuid(); v_code text; v_now timestamptz; v_exp timestamptz; v_last timestamptz; v_count bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT p.* INTO v_p FROM public.pickup_parcels p JOIN public.orders o ON o.id=p.order_id
    WHERE p.id=_parcel_id AND o.user_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Parcel unavailable'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=v_p.station_id AND status='approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station unavailable'; END IF;
  SELECT * INTO v_p FROM public.pickup_parcels WHERE id=_parcel_id FOR UPDATE;
  SELECT * INTO v_o FROM public.orders WHERE id=v_p.order_id FOR SHARE;
  IF v_o.user_id IS DISTINCT FROM auth.uid() OR v_p.seller_id=auth.uid() OR public.is_pickup_member(v_p.station_id) THEN
    RAISE EXCEPTION 'Independent customer account required';
  END IF;
  PERFORM public.pickup_collection_check_policy();
  IF v_p.status<>'received' OR v_o.payment_status<>'paid' OR v_o.payment_method='cod'
    OR v_o.status IN ('cancelled','delivered','completed') OR v_o.refund_status NOT IN ('none','rejected') THEN
    RAISE EXCEPTION 'Eligible prepaid received parcel required';
  END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_collection_proofs WHERE parcel_id=_parcel_id) THEN
    RAISE EXCEPTION 'Parcel already collected';
  END IF;
  v_now:=clock_timestamp();
  SELECT max(issued_at),count(*) INTO v_last,v_count FROM public.pickup_collection_challenges
    WHERE parcel_id=_parcel_id AND issued_at>v_now-interval '1 hour';
  IF v_count>=3 OR (v_last IS NOT NULL AND v_last>v_now-interval '1 minute') THEN
    RAISE EXCEPTION 'Collection code request limit reached; try later';
  END IF;
  v_exp:=v_now+interval '10 minutes';
  -- Random 8-digit code, generated from cryptographically random UUID bits.
  v_code:=lpad(((('x'||left(replace(gen_random_uuid()::text,'-',''),8))::bit(32)::bigint)%100000000)::text,8,'0');
  UPDATE public.pickup_collection_challenges SET revoked_at=v_now
    WHERE parcel_id=_parcel_id AND revoked_at IS NULL AND consumed_at IS NULL;
  INSERT INTO public.pickup_collection_challenges(parcel_id,customer_id,salt,code_hash,issued_at,expires_at)
    VALUES(_parcel_id,auth.uid(),v_salt,sha256(convert_to(v_salt::text||':'||v_code,'UTF8')),v_now,v_exp);
  RETURN jsonb_build_object('code',v_code,'expires_at',v_exp);
END $$;

-- Only an active operator at the correct approved station can confirm.
-- Invalid code attempts RETURN a failure result instead of raising, so the
-- rate-limit counter is committed. Never return the secret or buyer identity.
CREATE FUNCTION public.pickup_confirm_collection(_station_id uuid,_barcode text,_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_p public.pickup_parcels%ROWTYPE; v_o public.orders%ROWTYPE; v_ch public.pickup_collection_challenges%ROWTYPE; v_now timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=_station_id AND status='approved' FOR UPDATE;
  IF NOT FOUND OR NOT public.is_pickup_operator(_station_id) THEN RAISE EXCEPTION 'Station operator required'; END IF;
  PERFORM public.pickup_collection_check_policy();
  SELECT * INTO v_p FROM public.pickup_parcels WHERE station_id=_station_id AND barcode=_barcode FOR UPDATE;
  IF NOT FOUND OR v_p.status<>'received' THEN RAISE EXCEPTION 'Received parcel unavailable'; END IF;
  SELECT * INTO v_o FROM public.orders WHERE id=v_p.order_id FOR SHARE;
  IF auth.uid()=v_o.user_id OR auth.uid()=v_p.seller_id OR v_o.user_id=v_p.seller_id
     OR EXISTS(SELECT 1 FROM public.pickup_station_members m WHERE m.station_id=_station_id AND m.user_id=v_o.user_id AND m.status='active') THEN
    RAISE EXCEPTION 'Independent customer and operator required';
  END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_collection_proofs WHERE parcel_id=v_p.id) THEN
    RETURN jsonb_build_object('ok',false,'reason','already_collected');
  END IF;
  IF v_o.payment_status<>'paid' OR v_o.payment_method='cod' OR v_o.status IN ('cancelled','delivered','completed')
    OR v_o.refund_status NOT IN ('none','rejected') THEN RAISE EXCEPTION 'Eligible prepaid received parcel required'; END IF;
  SELECT * INTO v_ch FROM public.pickup_collection_challenges
    WHERE parcel_id=v_p.id AND customer_id=v_o.user_id AND revoked_at IS NULL AND consumed_at IS NULL FOR UPDATE;
  v_now:=clock_timestamp();
  IF NOT FOUND OR v_ch.expires_at<=v_now OR v_ch.attempts>=5 THEN
    RETURN jsonb_build_object('ok',false,'reason','code_unavailable');
  END IF;
  IF _code IS NULL OR _code !~ '^[0-9]{8}$' OR v_ch.code_hash IS DISTINCT FROM sha256(convert_to(v_ch.salt::text||':'||_code,'UTF8')) THEN
    UPDATE public.pickup_collection_challenges SET attempts=attempts+1 WHERE id=v_ch.id;
    RETURN jsonb_build_object('ok',false,'reason','invalid_code','attempts_remaining',4-v_ch.attempts);
  END IF;
  UPDATE public.pickup_collection_challenges SET consumed_at=v_now WHERE id=v_ch.id;
  INSERT INTO public.pickup_collection_proofs(parcel_id,challenge_id,customer_id,collected_by,collected_at)
    VALUES(v_p.id,v_ch.id,v_o.user_id,auth.uid(),v_now);
  RETURN jsonb_build_object('ok',true,'status','collected','collected_at',v_now);
END $$;

-- Restricted customer view: no secret storage, staff IDs or seller fees.
CREATE FUNCTION public.pickup_customer_collection(_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_enabled boolean; v_rows jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.orders WHERE id=_order_id AND user_id=auth.uid()) THEN
    RAISE EXCEPTION 'Order unavailable';
  END IF;
  SELECT parcel_operations_enabled AND collection_verification_enabled AND verification_method='otp'
    INTO v_enabled FROM public.pickup_settings WHERE id=true;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('parcel_id',p.id,'status',CASE WHEN c.parcel_id IS NOT NULL THEN 'collected' ELSE p.status END,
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
REVOKE EXECUTE ON FUNCTION public.pickup_collection_check_policy(),public.pickup_issue_collection_code(uuid),
  public.pickup_confirm_collection(uuid,text,text),public.pickup_customer_collection(uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_issue_collection_code(uuid),public.pickup_confirm_collection(uuid,text,text),
  public.pickup_customer_collection(uuid) TO authenticated;
COMMENT ON TABLE public.pickup_collection_proofs IS
  'Immutable physical handover evidence only. Does not release capacity or change order fulfillment/payment/escrow. Keep release gates disabled until final lifecycle and settlement integration.';
COMMIT;
