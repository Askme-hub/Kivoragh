-- After all requests are declined or completed and paid, run the entire file.
-- Preserve receipts, inventory and plan. No other shop changes.
BEGIN;
DO $pilot$
DECLARE shop uuid;
BEGIN
 SELECT s.user_id INTO STRICT shop FROM public.seller_profiles s WHERE s.slug='tm-computers' AND s.shop_name='TM COMPUTERS' FOR UPDATE;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=shop FOR UPDATE;
 PERFORM 1 FROM public.dine_in_live_config WHERE seller_id=shop FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=shop AND (momo_enabled OR prepaid_enabled OR sms_enabled OR staff_enabled))
 THEN RAISE EXCEPTION 'Shop configuration changed. Review before closing.'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_direct_requests WHERE seller_id=shop AND (state='prepay' OR (state='pending' AND created_at>=now()-interval '10 minutes')))
 OR EXISTS(SELECT 1 FROM public.dine_in_live_orders o WHERE o.seller_id=shop AND o.state<>'cancelled'
    AND (o.state<>'served' OR NOT EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=o.visit_id AND b.state IN ('cash_received','momo_received'))))
 THEN RAISE EXCEPTION 'Resolve open table requests and orders first. No settings changed.'; END IF;
 UPDATE public.dine_in_live_config SET ordering_enabled=false,direct_enabled=false,cash_enabled=false WHERE seller_id=shop;
END $pilot$;
COMMIT;
SELECT s.shop_name,c.ordering_enabled,c.direct_enabled,c.cash_enabled,c.momo_enabled,c.prepaid_enabled,c.sms_enabled,c.staff_enabled
FROM public.seller_profiles s JOIN public.dine_in_live_config c ON c.seller_id=s.user_id WHERE s.slug='tm-computers';
