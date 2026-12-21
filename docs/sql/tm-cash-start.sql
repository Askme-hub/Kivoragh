-- LIVE, owner-operated cash pilot. Run the entire file once, immediately before supervision.
-- No test kitchen, staff, SMS, MoMo, subscription or marketplace changes.
BEGIN;
DO $pilot$
DECLARE
 shop uuid;
BEGIN
 SELECT s.user_id INTO STRICT shop FROM public.seller_profiles s
 WHERE s.slug='tm-computers' AND s.shop_name='TM COMPUTERS' AND s.status='approved' FOR UPDATE;
 LOCK TABLE public.dine_in_live_config IN SHARE ROW EXCLUSIVE MODE;
 IF EXISTS (SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR direct_enabled)
 THEN RAISE EXCEPTION 'An ordering switch is already on. Review current pilots before changing global server settings.'; END IF;
 IF EXISTS (SELECT 1 FROM public.dine_in_live_config WHERE seller_id=shop AND
   (cash_enabled OR momo_enabled OR prepaid_enabled OR sms_enabled OR staff_enabled))
 THEN RAISE EXCEPTION 'Unexpected existing shop configuration'; END IF;
 IF (SELECT count(*) FROM public.dine_in_tables t WHERE t.seller_id=shop AND t.active)<>1
 OR NOT EXISTS(SELECT 1 FROM public.dine_in_tables t WHERE t.seller_id=shop AND t.active AND t.label='Table 01' AND t.area='indoor'
   AND public.dine_in_checkin_available(t.id,t.qr_token))
 THEN RAISE EXCEPTION 'Only indoor Table 01 should be active and QR ready'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.products p JOIN public.storefront_product_prices v ON v.id=p.id
   WHERE p.seller_id=shop AND p.product_type='food' AND p.approval_status='approved' AND p.stock>0 AND v.price>0)
 THEN RAISE EXCEPTION 'No priced in-stock meal'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_direct_requests WHERE seller_id=shop AND state IN ('pending','prepay'))
 OR EXISTS(SELECT 1 FROM public.dine_in_prepay WHERE seller_id=shop AND state IN ('claimed','review'))
 OR EXISTS(SELECT 1 FROM public.dine_in_checkins c JOIN public.dine_in_tables t ON t.id=c.table_id
    WHERE t.seller_id=shop AND (c.session_expires>now() OR c.invite_expires>now()))
 OR EXISTS(SELECT 1 FROM public.dine_in_live_orders o WHERE o.seller_id=shop AND o.state<>'cancelled'
    AND (o.state<>'served' OR NOT EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=o.visit_id AND b.state IN ('cash_received','momo_received'))))
 THEN RAISE EXCEPTION 'Existing session, request, payment or order needs review'; END IF;
 INSERT INTO public.dine_in_live_config(seller_id,ordering_enabled,cash_enabled,direct_enabled,staff_enabled,momo_enabled,prepaid_enabled,sms_enabled)
 VALUES(shop,true,true,true,false,false,false,false)
 ON CONFLICT(seller_id) DO UPDATE SET ordering_enabled=true,cash_enabled=true,direct_enabled=true;
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_tables t CROSS JOIN LATERAL public.dine_in_direct_table(t.qr_token,'tm-computers') d
 WHERE t.seller_id=shop AND d.seller_id=shop AND t.id=d.table_id AND t.label='Table 01' AND t.active)
 THEN RAISE EXCEPTION 'Ordering gate closed. Check active plan, shop availability and legacy kitchen pilot.'; END IF;
END $pilot$;
COMMIT;
SELECT s.shop_name,c.ordering_enabled,c.direct_enabled,c.cash_enabled,c.momo_enabled,c.prepaid_enabled,c.sms_enabled,c.staff_enabled
FROM public.seller_profiles s JOIN public.dine_in_live_config c ON c.seller_id=s.user_id WHERE s.slug='tm-computers';
