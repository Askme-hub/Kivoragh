-- 0057: audited seller escrow release for verified partner collections.
-- Existing ordinary order release and manual withdrawal functions unchanged
-- in behavior. No real provider or payout call. Keep new gate disabled.
BEGIN;
ALTER TABLE public.pickup_settings ADD COLUMN partner_seller_release_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE public.pickup_seller_escrow_releases (
  item_id uuid PRIMARY KEY REFERENCES public.order_items(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES public.pickup_order_assignments(order_id) ON DELETE RESTRICT,
  seller_id uuid NOT NULL,
  amount numeric(12,2) NOT NULL CHECK(amount>0 AND amount<='1000000000'::numeric),
  released_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.pickup_seller_escrow_releases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_seller_escrow_releases FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER pickup_seller_release_immutable BEFORE UPDATE OR DELETE ON public.pickup_seller_escrow_releases
  FOR EACH ROW EXECUTE FUNCTION public.pickup_listing_immutable();
CREATE TRIGGER pickup_seller_release_no_truncate BEFORE TRUNCATE ON public.pickup_seller_escrow_releases
  FOR EACH STATEMENT EXECUTE FUNCTION public.pickup_listing_immutable();

-- Internal-only eligibility. The 48 hours are anchored independently to the
-- immutable verified handover, not merely the mutable order item due date.
CREATE FUNCTION public.pickup_seller_release_eligible(_item_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.order_items i
    JOIN public.pickup_order_assignments a ON a.order_id=i.order_id AND a.seller_id=i.seller_id
    JOIN public.orders o ON o.id=a.order_id AND o.user_id=a.customer_id
    JOIN public.pickup_parcels p ON p.order_id=a.order_id AND p.seller_id=a.seller_id AND p.station_id=a.station_id
      AND p.partnership_id=a.partnership_id AND p.accepted_offer_id=a.accepted_offer_id AND p.status='received'
    JOIN public.pickup_collection_proofs c ON c.parcel_id=p.id AND c.customer_id=a.customer_id
    JOIN public.pickup_payment_requests r ON r.order_id=a.order_id AND r.customer_id=a.customer_id
      AND r.reference=o.payment_reference AND r.amount=a.order_total
    WHERE i.id=_item_id AND i.fulfillment_status='delivered' AND i.escrow_released=false
      AND i.seller_net>0 AND i.escrow_release_at<=now()
      AND c.collected_at+interval '48 hours'<=now()
      AND o.status='delivered' AND o.payment_status='paid' AND o.payment_method='online'
      AND o.total=a.order_total AND o.amount_paid=a.order_total AND o.store_credit_applied=0
      AND o.refund_status='none'
      AND EXISTS(SELECT 1 FROM public.pickup_settings WHERE id=true AND partner_seller_release_enabled)
      AND NOT EXISTS(SELECT 1 FROM public.order_issues x WHERE x.order_id=o.id AND x.status='open')
  );
$$;

CREATE OR REPLACE FUNCTION public.pickup_guard_assigned_item()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order_id uuid; v_status text;
BEGIN
  IF TG_OP='INSERT' THEN v_order_id:=NEW.order_id; ELSE v_order_id:=OLD.order_id; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE order_id=v_order_id)
    AND (TG_OP<>'UPDATE' OR NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE order_id=NEW.order_id)) THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP<>'UPDATE' THEN RAISE EXCEPTION 'Assigned pickup order items are locked'; END IF;
  -- Only the audited escrow release transaction may flip this flag. A direct
  -- update cannot create its private authorization record.
  IF OLD.escrow_released IS FALSE AND NEW.escrow_released IS TRUE
    AND (to_jsonb(NEW)-'escrow_released') IS NOT DISTINCT FROM (to_jsonb(OLD)-'escrow_released')
    AND EXISTS(SELECT 1 FROM public.pickup_seller_escrow_releases r
      WHERE r.item_id=OLD.id AND r.order_id=OLD.order_id AND r.seller_id=OLD.seller_id
        AND r.amount=OLD.seller_net)
    AND public.pickup_seller_release_eligible(OLD.id)
  THEN RETURN NEW; END IF;
  IF (to_jsonb(NEW)-ARRAY['fulfillment_status','rider_name','rider_phone','tracking_note']::text[])
    IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['fulfillment_status','rider_name','rider_phone','tracking_note']::text[]) THEN
    RAISE EXCEPTION 'Assigned pickup order item financial fields are locked';
  END IF;
  IF OLD.fulfillment_status='delivered' AND NEW.fulfillment_status IS DISTINCT FROM OLD.fulfillment_status THEN
    RAISE EXCEPTION 'Collected pickup items require dispute review';
  END IF;
  IF NEW.fulfillment_status IS DISTINCT FROM OLD.fulfillment_status THEN
    IF NEW.fulfillment_status='shipped' THEN RAISE EXCEPTION 'Use the pickup parcel workflow for this order'; END IF;
    IF NEW.fulfillment_status='delivered' THEN
      IF OLD.fulfillment_status NOT IN ('pending','processing') OR OLD.fulfillment_status IS NULL OR OLD.seller_net IS NOT NULL
        OR NOT EXISTS(SELECT 1 FROM public.pickup_order_assignments a JOIN public.pickup_parcels p ON p.order_id=a.order_id AND p.seller_id=a.seller_id AND p.station_id=a.station_id
          JOIN public.pickup_collection_proofs c ON c.parcel_id=p.id AND c.customer_id=a.customer_id
          JOIN public.orders o ON o.id=a.order_id
          WHERE a.order_id=v_order_id AND a.seller_id=OLD.seller_id AND o.payment_status='paid' AND o.status='placed'
            AND o.payment_method='online' AND o.refund_status='none' AND p.status='received') THEN
        RAISE EXCEPTION 'Use the pickup parcel workflow for this order'; END IF;
      -- Existing escrow_on_delivery trigger calculates seller earnings after this guard.
      RETURN NEW;
    END IF;
    IF NEW.fulfillment_status='cancelled' THEN
      SELECT status INTO v_status FROM public.orders WHERE id=v_order_id;
      IF v_status IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Cancel the pickup order through its order workflow'; END IF;
    ELSIF NEW.fulfillment_status NOT IN ('pending','processing') OR OLD.fulfillment_status='cancelled' THEN
      RAISE EXCEPTION 'Invalid pickup fulfillment transition';
    END IF;
  END IF;
  RETURN NEW;
END $$;


-- Serialize partner issue changes against release. RLS and existing issue
-- permissions are unchanged. An issue already committed before release
-- blocks it; post-release disputes still need the separate return workflow.
CREATE FUNCTION public.pickup_lock_order_issue()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_old uuid; v_new uuid;
BEGIN
  IF TG_OP<>'INSERT' THEN v_old:=OLD.order_id; END IF;
  IF TG_OP<>'DELETE' THEN v_new:=NEW.order_id; END IF;
  PERFORM 1 FROM public.orders o JOIN public.pickup_order_assignments a ON a.order_id=o.id
    WHERE o.id IN (v_old,v_new) ORDER BY o.id FOR UPDATE OF o;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pickup_lock_order_issue BEFORE INSERT OR UPDATE OR DELETE ON public.order_issues
  FOR EACH ROW EXECUTE FUNCTION public.pickup_lock_order_issue();

-- Preserve deployed signature and ordinary eligibility. Lock relevant partner
-- orders before reading issue state and taking item locks. Never credit twice.
CREATE OR REPLACE FUNCTION public.release_seller_escrow_internal(_seller_id uuid,_order_id uuid DEFAULT NULL::uuid)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_total numeric:=0; v_escrow numeric; r record;
BEGIN
  PERFORM 1 FROM public.orders o JOIN public.pickup_order_assignments a ON a.order_id=o.id
    WHERE a.seller_id=_seller_id AND (_order_id IS NULL OR o.id=_order_id)
      AND o.status='delivered' AND EXISTS(SELECT 1 FROM public.order_items i
        WHERE i.order_id=o.id AND i.seller_id=_seller_id AND i.escrow_released=false
          AND i.seller_net>0 AND i.escrow_release_at<=now())
    ORDER BY o.id FOR UPDATE OF o;
  FOR r IN SELECT oi.id,oi.seller_net,oi.order_id,oi.name,a.order_id IS NOT NULL AS partner
    FROM public.order_items oi JOIN public.orders o ON o.id=oi.order_id
    LEFT JOIN public.pickup_order_assignments a ON a.order_id=oi.order_id
    WHERE oi.seller_id=_seller_id AND (_order_id IS NULL OR oi.order_id=_order_id)
      AND oi.fulfillment_status='delivered' AND oi.escrow_released=false
      AND oi.seller_net>0 AND oi.escrow_release_at<=now() AND o.status<>'cancelled'
      AND (o.payment_status='paid' OR (o.payment_method='cod' AND o.payment_status<>'failed'))
      AND NOT EXISTS(SELECT 1 FROM public.order_issues i WHERE i.order_id=oi.order_id AND i.status='open')
      AND (a.order_id IS NULL OR public.pickup_seller_release_eligible(oi.id))
    ORDER BY oi.id FOR UPDATE OF oi
  LOOP
    IF r.partner THEN
      -- Recheck after acquiring the row lock. Insert authorization in the same
      -- transaction as the flag, earning record, and wallet balance transfer.
      IF NOT public.pickup_seller_release_eligible(r.id) THEN CONTINUE; END IF;
      INSERT INTO public.pickup_seller_escrow_releases(item_id,order_id,seller_id,amount)
        VALUES(r.id,r.order_id,_seller_id,r.seller_net);
    END IF;
    UPDATE public.order_items SET escrow_released=true WHERE id=r.id AND escrow_released=false;
    IF NOT FOUND THEN RAISE EXCEPTION 'Escrow release state changed'; END IF;
    v_total:=v_total+r.seller_net;
    INSERT INTO public.transactions(seller_id,type,amount,order_id,description)
      VALUES(_seller_id,'earning',r.seller_net,r.order_id,'Sale released: '||r.name);
  END LOOP;
  IF v_total>0 THEN
    SELECT escrow INTO v_escrow FROM public.seller_wallets WHERE user_id=_seller_id FOR UPDATE;
    IF NOT FOUND OR v_escrow IS NULL OR v_escrow<v_total THEN
      RAISE EXCEPTION 'Escrow balance mismatch. Admin review required';
    END IF;
    UPDATE public.seller_wallets SET escrow=escrow-v_total,balance=balance+v_total,
      total_earned=coalesce(total_earned,0)+v_total,updated_at=now() WHERE user_id=_seller_id;
  END IF;
  RETURN v_total;
END $$;

-- Ordinary customer confirmation continues to shorten the original hold.
-- Partner handover already confirms receipt, so this old endpoint must never
-- shorten its independently enforced 48-hour hold or release seller funds.
CREATE OR REPLACE FUNCTION public.confirm_order_received(_order_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order public.orders%ROWTYPE; s uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id=_order_id AND user_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_order.status='cancelled' THEN RAISE EXCEPTION 'This order was cancelled'; END IF;
  IF v_order.payment_status IS DISTINCT FROM 'paid' AND (v_order.payment_method IS DISTINCT FROM 'cod' OR v_order.payment_status='failed') THEN
    RAISE EXCEPTION 'Payment is not confirmed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.order_items WHERE order_id=_order_id AND fulfillment_status='delivered') THEN
    RAISE EXCEPTION 'No delivered items to confirm'; END IF;
  IF EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE order_id=_order_id) THEN
    IF v_order.status IS DISTINCT FROM 'delivered' OR NOT EXISTS(
      SELECT 1 FROM public.pickup_order_assignments a JOIN public.pickup_parcels p ON p.order_id=a.order_id
      AND p.seller_id=a.seller_id AND p.station_id=a.station_id
      JOIN public.pickup_collection_proofs c ON c.parcel_id=p.id AND c.customer_id=a.customer_id
      WHERE a.order_id=_order_id AND a.customer_id=auth.uid()
    ) THEN RAISE EXCEPTION 'Verified pickup collection required'; END IF;
    RETURN;
  END IF;
  UPDATE public.order_items SET escrow_release_at=now() WHERE order_id=_order_id AND fulfillment_status='delivered' AND escrow_released=false;
  FOR s IN SELECT DISTINCT seller_id FROM public.order_items WHERE order_id=_order_id AND seller_id IS NOT NULL ORDER BY seller_id
  LOOP PERFORM public.release_seller_escrow_internal(s,_order_id); END LOOP;
END $$;

REVOKE EXECUTE ON FUNCTION public.pickup_seller_release_eligible(uuid),public.pickup_guard_assigned_item(),
  public.pickup_lock_order_issue(),public.release_seller_escrow_internal(uuid,uuid),public.confirm_order_received(uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.release_seller_escrow_internal(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_order_received(uuid) TO authenticated,service_role;
COMMENT ON TABLE public.pickup_seller_escrow_releases IS
  'Immutable per-item authorization and audit for seller escrow release. Created atomically with seller earning and wallet transfer. Does not send funds externally.';
COMMIT;
