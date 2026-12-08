-- 0058: station handling fee accrual and controlled release.
-- Separate from seller balances. No cash payout, withdrawal or transport credit.
-- All station balances are derived from immutable per-order records.
BEGIN;
ALTER TABLE public.pickup_settings ADD COLUMN station_earnings_release_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE public.pickup_station_earnings (
  order_id uuid PRIMARY KEY REFERENCES public.pickup_order_assignments(order_id) ON DELETE RESTRICT,
  parcel_id uuid NOT NULL UNIQUE REFERENCES public.pickup_collection_proofs(parcel_id) ON DELETE RESTRICT,
  station_id uuid NOT NULL REFERENCES public.pickup_stations(id) ON DELETE RESTRICT,
  amount numeric(10,2) NOT NULL CHECK(amount BETWEEN 0 AND 1000),
  earned_at timestamptz NOT NULL
);
CREATE INDEX pickup_station_earnings_station_idx ON public.pickup_station_earnings(station_id,earned_at DESC,order_id);
CREATE TABLE public.pickup_station_earning_releases (
  order_id uuid PRIMARY KEY REFERENCES public.pickup_station_earnings(order_id) ON DELETE RESTRICT,
  released_by uuid NOT NULL,
  released_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.pickup_station_earnings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_station_earning_releases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_station_earnings,public.pickup_station_earning_releases FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER pickup_station_earning_immutable BEFORE UPDATE OR DELETE ON public.pickup_station_earnings
  FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_station_earning_no_truncate BEFORE TRUNCATE ON public.pickup_station_earnings
  FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_station_release_immutable BEFORE UPDATE OR DELETE ON public.pickup_station_earning_releases
  FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_station_release_no_truncate BEFORE TRUNCATE ON public.pickup_station_earning_releases
  FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();

-- Runs AFTER pickup_complete_collected_order (alphabetical trigger ordering).
-- The fee is the immutable checkout amount, not a current listing price.
CREATE FUNCTION public.pickup_post_station_earning()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_a public.pickup_order_assignments%ROWTYPE; v_p public.pickup_parcels%ROWTYPE;
BEGIN
  SELECT * INTO v_p FROM public.pickup_parcels WHERE id=NEW.parcel_id;
  SELECT * INTO v_a FROM public.pickup_order_assignments WHERE order_id=v_p.order_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF v_p.station_id IS DISTINCT FROM v_a.station_id OR v_p.seller_id IS DISTINCT FROM v_a.seller_id
    OR v_p.handling_fee IS DISTINCT FROM v_a.handling_fee OR v_p.accepted_offer_id IS DISTINCT FROM v_a.accepted_offer_id
    OR NEW.customer_id IS DISTINCT FROM v_a.customer_id OR v_p.status IS DISTINCT FROM 'received'
    OR NOT EXISTS(SELECT 1 FROM public.orders o JOIN public.pickup_payment_requests r ON r.order_id=o.id
      WHERE o.id=v_a.order_id AND o.status='delivered' AND o.payment_status='paid' AND o.payment_method='online'
        AND o.refund_status='none' AND o.user_id=v_a.customer_id AND r.customer_id=v_a.customer_id
        AND o.payment_reference=r.reference AND o.amount_paid=v_a.order_total AND o.total=v_a.order_total
        AND r.amount=v_a.order_total AND o.store_credit_applied=0)
    THEN RAISE EXCEPTION 'Station earning requires verified completed prepaid collection'; END IF;
  INSERT INTO public.pickup_station_earnings(order_id,parcel_id,station_id,amount,earned_at)
    VALUES(v_a.order_id,NEW.parcel_id,v_a.station_id,v_a.handling_fee,NEW.collected_at);
  RETURN NEW;
END $$;
CREATE TRIGGER pickup_post_station_earning AFTER INSERT ON public.pickup_collection_proofs
  FOR EACH ROW EXECUTE FUNCTION public.pickup_post_station_earning();

-- Internal eligibility, independently anchored to the immutable handover.
CREATE FUNCTION public.pickup_station_earning_eligible(_order_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(
   SELECT 1 FROM public.pickup_station_earnings e
   JOIN public.pickup_order_assignments a ON a.order_id=e.order_id AND a.station_id=e.station_id AND a.handling_fee=e.amount
   JOIN public.pickup_parcels p ON p.id=e.parcel_id AND p.order_id=a.order_id AND p.station_id=a.station_id
     AND p.seller_id=a.seller_id AND p.accepted_offer_id=a.accepted_offer_id AND p.status='received'
   JOIN public.pickup_collection_proofs c ON c.parcel_id=p.id AND c.customer_id=a.customer_id AND c.collected_at=e.earned_at
   JOIN public.orders o ON o.id=a.order_id AND o.user_id=a.customer_id
   JOIN public.pickup_payment_requests r ON r.order_id=o.id AND r.customer_id=a.customer_id AND r.reference=o.payment_reference
   WHERE e.order_id=_order_id AND e.amount>0 AND e.earned_at+interval '48 hours'<=now()
     AND o.status='delivered' AND o.payment_status='paid' AND o.payment_method='online' AND o.refund_status='none'
     AND o.total=a.order_total AND o.amount_paid=a.order_total AND r.amount=a.order_total AND o.store_credit_applied=0
     AND NOT EXISTS(SELECT 1 FROM public.order_issues i WHERE i.order_id=o.id AND i.status='open')
 );
$$;

-- Explicit admin approval after maturity. Lock the order before checking
-- issues, consistent with 0057's issue trigger. No external funds transfer.
CREATE FUNCTION public.pickup_admin_release_station_earning(_order_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_e public.pickup_station_earnings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  PERFORM 1 FROM public.orders WHERE id=_order_id FOR UPDATE;
  SELECT * INTO v_e FROM public.pickup_station_earnings WHERE order_id=_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station earning unavailable'; END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_station_earning_releases WHERE order_id=_order_id) THEN RETURN 'already_released'; END IF;
  PERFORM 1 FROM public.pickup_settings WHERE id=true AND station_earnings_release_enabled FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station earnings release is disabled'; END IF;
  IF NOT public.pickup_station_earning_eligible(_order_id) THEN RAISE EXCEPTION 'Station earning is not eligible for release'; END IF;
  INSERT INTO public.pickup_station_earning_releases(order_id,released_by) VALUES(_order_id,auth.uid());
  RETURN 'released';
END $$;

-- Only station owner and platform admin see financial amounts. Station
-- managers, agents, sellers and customers have no station financial access.
-- A suspended owner may still inspect historical balances through this RPC.
CREATE FUNCTION public.pickup_station_wallet_workspace(_station_id uuid,_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_admin boolean; v_enabled boolean; v_pending numeric; v_available numeric; v_total numeric; v_rows jsonb; v_count bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  v_admin:=public.has_role(auth.uid(),'admin');
  IF NOT EXISTS(SELECT 1 FROM public.pickup_stations s WHERE s.id=_station_id
    AND (v_admin OR s.owner_user_id=auth.uid())) THEN RAISE EXCEPTION 'Station wallet unavailable'; END IF;
  IF _offset IS NULL OR _offset NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'Invalid wallet page'; END IF;
  SELECT station_earnings_release_enabled INTO v_enabled FROM public.pickup_settings WHERE id=true;
  SELECT coalesce(sum(e.amount) FILTER(WHERE r.order_id IS NULL),0),
    coalesce(sum(e.amount) FILTER(WHERE r.order_id IS NOT NULL),0),coalesce(sum(e.amount),0),count(*)
    INTO v_pending,v_available,v_total,v_count
    FROM public.pickup_station_earnings e LEFT JOIN public.pickup_station_earning_releases r ON r.order_id=e.order_id
    WHERE e.station_id=_station_id;
  SELECT coalesce(jsonb_agg(x.data ORDER BY x.earned_at DESC,x.order_id DESC),'[]'::jsonb) INTO v_rows FROM (
    SELECT e.order_id,e.earned_at,jsonb_build_object('order_id',e.order_id,'barcode',p.barcode,
      'amount',e.amount,'earned_at',e.earned_at,'eligible_at',e.earned_at+interval '48 hours','released_at',r.released_at,
      'status',CASE WHEN e.amount=0 THEN 'no_fee' WHEN r.order_id IS NOT NULL THEN 'released'
        WHEN EXISTS(SELECT 1 FROM public.order_issues i WHERE i.order_id=e.order_id AND i.status='open') THEN 'disputed'
        WHEN public.pickup_station_earning_eligible(e.order_id) THEN 'eligible' ELSE 'held' END,
      'can_release',v_admin AND coalesce(v_enabled,false) AND r.order_id IS NULL AND public.pickup_station_earning_eligible(e.order_id)) AS data
    FROM public.pickup_station_earnings e JOIN public.pickup_parcels p ON p.id=e.parcel_id
    LEFT JOIN public.pickup_station_earning_releases r ON r.order_id=e.order_id
    WHERE e.station_id=_station_id ORDER BY e.earned_at DESC,e.order_id DESC LIMIT 25 OFFSET _offset
  ) x;
  RETURN jsonb_build_object('release_enabled',coalesce(v_enabled,false),'total_earned',v_total,
    'held_balance',v_pending,'released_balance',v_available,'count',v_count,'earnings',v_rows,
    'withdrawals_enabled',false);
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_post_station_earning(),public.pickup_station_earning_eligible(uuid),
  public.pickup_admin_release_station_earning(uuid),public.pickup_station_wallet_workspace(uuid,integer)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_admin_release_station_earning(uuid),public.pickup_station_wallet_workspace(uuid,integer) TO authenticated;
COMMENT ON TABLE public.pickup_station_earnings IS 'Station handling fee only; immutable accrual on verified assigned handover. No transport reimbursement or seller product earnings.';
COMMENT ON TABLE public.pickup_station_earning_releases IS 'Internal release authorization, not payout. Withdrawals require a separate reservation and reconciliation workflow.';
COMMIT;
