-- 0061: eligibility-only partner COD policies. No order, payment, parcel,
-- cash collection or remittance is authorized by this preview.
BEGIN;
ALTER TABLE public.pickup_settings ADD COLUMN partner_cod_checkout_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE public.pickup_cod_policies (
 partnership_id uuid PRIMARY KEY REFERENCES public.seller_pickup_partnerships(id) ON DELETE RESTRICT,
 accepted_offer_id uuid NOT NULL REFERENCES public.pickup_partnership_offer_decisions(offer_id) ON DELETE RESTRICT,
 mode text NOT NULL CHECK(mode IN ('prepaid_only','transport_prepaid','trusted_full_cod','limited_full_cod')),
 maximum_total numeric(12,2) NOT NULL CHECK(maximum_total BETWEEN 0 AND 100000),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((mode='prepaid_only' AND maximum_total=0) OR (mode<>'prepaid_only' AND maximum_total>0))
);
ALTER TABLE public.pickup_cod_policies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_cod_policies FROM PUBLIC,anon,authenticated,service_role;

-- Opt-in is tied to the exact accepted pricing agreement. A new accepted
-- offer requires renewed opt-in. Station must explicitly support COD.
CREATE FUNCTION public.pickup_set_cod_policy(_partnership_id uuid,_mode text,_maximum_total numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_p public.seller_pickup_partnerships%ROWTYPE; v_s public.pickup_stations%ROWTYPE; v_offer public.pickup_partnership_offers%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _mode IS NULL OR _mode NOT IN ('prepaid_only','transport_prepaid','trusted_full_cod','limited_full_cod')
  OR _maximum_total IS NULL OR _maximum_total='NaN'::numeric OR _maximum_total NOT BETWEEN 0 AND 100000
  OR _maximum_total<>round(_maximum_total,2) OR (_mode='prepaid_only') IS DISTINCT FROM (_maximum_total=0)
 THEN RAISE EXCEPTION 'Invalid COD policy'; END IF;
 SELECT * INTO v_p FROM public.seller_pickup_partnerships WHERE id=_partnership_id AND seller_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Seller partnership unavailable'; END IF;
 SELECT * INTO v_s FROM public.pickup_stations WHERE id=v_p.station_id FOR UPDATE;
 PERFORM 1 FROM public.seller_profiles WHERE user_id=auth.uid() FOR SHARE;
 SELECT * INTO v_p FROM public.seller_pickup_partnerships WHERE id=_partnership_id AND seller_id=auth.uid() FOR UPDATE;
 IF NOT FOUND OR NOT public.is_approved_seller(auth.uid()) THEN RAISE EXCEPTION 'Seller partnership unavailable'; END IF;
 IF _mode='prepaid_only' THEN
   DELETE FROM public.pickup_cod_policies WHERE partnership_id=_partnership_id; RETURN;
 END IF;
 IF v_p.status<>'active' OR v_s.status<>'approved' OR NOT ('cod_collection'=ANY(v_s.collection_services))
  OR NOT ('parcel_collection'=ANY(v_s.collection_services)) THEN RAISE EXCEPTION 'Active COD-capable station required'; END IF;
 SELECT o.* INTO v_offer FROM public.pickup_partnership_offers o JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id
 WHERE o.partnership_id=v_p.id AND d.decision='accepted' ORDER BY o.version_number DESC LIMIT 1;
 IF NOT FOUND OR v_offer.cod_extra_fee IS NULL THEN RAISE EXCEPTION 'Mutually accepted COD fee required'; END IF;
 INSERT INTO public.pickup_cod_policies(partnership_id,accepted_offer_id,mode,maximum_total)
 VALUES(v_p.id,v_offer.id,_mode,_maximum_total)
 ON CONFLICT(partnership_id) DO UPDATE SET accepted_offer_id=EXCLUDED.accepted_offer_id,mode=EXCLUDED.mode,
 maximum_total=EXCLUDED.maximum_total,updated_at=clock_timestamp();
END $$;

CREATE FUNCTION public.pickup_cod_policy_workspace(_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_rows jsonb; v_flag boolean; v_limit numeric;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_approved_seller(auth.uid()) THEN RAISE EXCEPTION 'Seller access required'; END IF;
 IF _offset IS NULL OR _offset NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'Invalid page'; END IF;
 SELECT cod_enabled,first_time_cod_limit INTO v_flag,v_limit FROM public.pickup_settings WHERE id=true;
 SELECT coalesce(jsonb_agg(x.data ORDER BY x.id),'[]'::jsonb) INTO v_rows FROM (
 SELECT p.id,jsonb_build_object('partnership_id',p.id,'station_name',s.business_name,'station_code',s.station_code,
  'cod_capable',s.status='approved' AND 'cod_collection'=ANY(s.collection_services) AND 'parcel_collection'=ANY(s.collection_services) AND o.cod_extra_fee IS NOT NULL,
  'cod_fee',o.cod_extra_fee,'mode',CASE WHEN c.accepted_offer_id=o.id THEN c.mode ELSE 'prepaid_only' END,
  'maximum_total',CASE WHEN c.accepted_offer_id=o.id THEN c.maximum_total ELSE 0 END,
  'agreement_changed',c.partnership_id IS NOT NULL AND c.accepted_offer_id IS DISTINCT FROM o.id) AS data
 FROM public.seller_pickup_partnerships p JOIN public.pickup_stations s ON s.id=p.station_id
 LEFT JOIN LATERAL (SELECT o.id,o.cod_extra_fee FROM public.pickup_partnership_offers o
 JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id WHERE o.partnership_id=p.id AND d.decision='accepted'
 ORDER BY o.version_number DESC LIMIT 1) o ON true
 LEFT JOIN public.pickup_cod_policies c ON c.partnership_id=p.id
 WHERE p.seller_id=auth.uid() AND p.status='active' ORDER BY p.id LIMIT 25 OFFSET _offset
 ) x;
 RETURN jsonb_build_object('policy_enabled',coalesce(v_flag,false),'first_time_limit',coalesce(v_limit,0),'checkout_enabled',false,'partnerships',v_rows);
END $$;

-- Read-only estimate. Existing SMS OTP records must match the exact phone,
-- verified within 24h, and not recently verified on another account.
-- A trusted customer has at least one verified, paid partner collection.
-- All COD previews require zero unresolved COD orders and open order issues.
-- Preview never grants authority to create an order. Future checkout MUST
-- repeat these checks with customer/phone locking and atomically reserve risk.
CREATE FUNCTION public.pickup_cod_eligibility(_quote_id uuid,_phone text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_q public.pickup_transport_quotes%ROWTYPE; v_p public.pickup_cod_policies%ROWTYPE;
 v_o public.pickup_partnership_offers%ROWTYPE; v_s public.pickup_stations%ROWTYPE; v_cfg public.pickup_settings%ROWTYPE;
 v_phone text; v_snap jsonb; v_total numeric; v_trusted boolean; v_upfront numeric;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT * INTO v_q FROM public.pickup_transport_quotes WHERE id=_quote_id AND customer_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Quote unavailable'; END IF;
 SELECT * INTO v_cfg FROM public.pickup_settings WHERE id=true;
 IF NOT FOUND OR NOT v_cfg.cod_enabled THEN RETURN jsonb_build_object('eligible',false,'checkout_enabled',false,'reason','disabled'); END IF;
 IF EXISTS(SELECT 1 FROM public.pickup_order_assignments WHERE quote_id=_quote_id) THEN RETURN jsonb_build_object('eligible',false,'checkout_enabled',false,'reason','already_ordered'); END IF;
 SELECT * INTO v_s FROM public.pickup_stations WHERE id=v_q.station_id;
 SELECT * INTO v_p FROM public.pickup_cod_policies WHERE partnership_id=v_q.partnership_id;
 SELECT o.* INTO v_o FROM public.pickup_partnership_offers o JOIN public.pickup_partnership_offer_decisions d ON d.offer_id=o.id
 WHERE o.partnership_id=v_q.partnership_id AND d.decision='accepted' ORDER BY o.version_number DESC LIMIT 1;
 IF v_p.mode IS NULL OR v_p.mode='prepaid_only' OR v_p.accepted_offer_id IS DISTINCT FROM v_o.id
  OR v_q.accepted_offer_id IS DISTINCT FROM v_o.id OR v_o.cod_extra_fee IS NULL OR v_s.status IS DISTINCT FROM 'approved'
  OR NOT ('cod_collection'=ANY(v_s.collection_services)) THEN
   RETURN jsonb_build_object('eligible',false,'checkout_enabled',false,'reason','prepaid_only');
 END IF;
 v_phone:=translate(trim(coalesce(_phone,'')),'+ -()','');
 IF length(v_phone)=10 AND left(v_phone,1)='0' THEN v_phone:='233'||substr(v_phone,2);
 ELSIF length(v_phone)=9 THEN v_phone:='233'||v_phone; END IF;
 IF length(v_phone)<>12 OR left(v_phone,3)<>'233' OR translate(v_phone,'0123456789','')<>''
 OR NOT EXISTS(SELECT 1 FROM public.phone_verifications WHERE user_id=auth.uid() AND phone=v_phone
   AND verified_at>=now()-interval '24 hours' AND verified_at<=now())
 OR EXISTS(SELECT 1 FROM public.phone_verifications WHERE user_id<>auth.uid() AND phone=v_phone
   AND verified_at>=now()-interval '24 hours' AND verified_at<=now())
 THEN RETURN jsonb_build_object('eligible',false,'checkout_enabled',false,'reason','phone_verification_required'); END IF;
 IF EXISTS(SELECT 1 FROM public.orders WHERE user_id=auth.uid() AND payment_method='cod'
  AND (status IS NULL OR status NOT IN ('cancelled','delivered','completed') OR (status IN ('delivered','completed') AND payment_status IS DISTINCT FROM 'paid')))
 OR EXISTS(SELECT 1 FROM public.order_issues i JOIN public.orders o ON o.id=i.order_id WHERE o.user_id=auth.uid() AND i.status='open')
 THEN RETURN jsonb_build_object('eligible',false,'checkout_enabled',false,'reason','unresolved_order'); END IF;
 v_snap:=public.pickup_checkout_snapshot(_quote_id,auth.uid());
 v_total:=(v_snap->>'total')::numeric+v_o.cod_extra_fee;
 SELECT EXISTS(SELECT 1 FROM public.pickup_order_assignments a JOIN public.orders o ON o.id=a.order_id
 JOIN public.pickup_parcels p ON p.order_id=a.order_id AND p.seller_id=a.seller_id AND p.station_id=a.station_id
 JOIN public.pickup_collection_proofs c ON c.parcel_id=p.id AND c.customer_id=a.customer_id
 WHERE a.customer_id=auth.uid() AND o.user_id=auth.uid() AND o.payment_status='paid' AND o.status='delivered' AND o.refund_status='none') INTO v_trusted;
 IF v_total>v_p.maximum_total THEN RETURN jsonb_build_object('eligible',false,'checkout_enabled',false,'reason','seller_limit'); END IF;
 IF NOT v_trusted AND (v_cfg.first_time_cod_limit<=0 OR v_total>v_cfg.first_time_cod_limit) THEN
  RETURN jsonb_build_object('eligible',false,'checkout_enabled',false,'reason','first_time_limit'); END IF;
 IF v_p.mode='trusted_full_cod' AND NOT v_trusted THEN RETURN jsonb_build_object('eligible',false,'checkout_enabled',false,'reason','trusted_customer_required'); END IF;
 v_upfront:=CASE WHEN v_p.mode='transport_prepaid' THEN v_q.transport_fee ELSE 0 END;
 RETURN jsonb_build_object('eligible',true,'checkout_enabled',false,'trusted_customer',v_trusted,'mode',v_p.mode,
  'product_subtotal',v_snap->'product_subtotal','handling_fee',v_q.handling_fee,'transport_fee',v_q.transport_fee,
  'cod_fee',v_o.cod_extra_fee,'total',v_total,'upfront',v_upfront,'due_at_station',v_total-v_upfront);
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_set_cod_policy(uuid,text,numeric),public.pickup_cod_policy_workspace(integer),public.pickup_cod_eligibility(uuid,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_set_cod_policy(uuid,text,numeric),public.pickup_cod_policy_workspace(integer),public.pickup_cod_eligibility(uuid,text) TO authenticated;
COMMENT ON COLUMN public.pickup_settings.partner_cod_checkout_enabled IS 'Reserved for future atomic COD checkout; no order creation or cash collection is enabled by 0061.';
COMMIT;
