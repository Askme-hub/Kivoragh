-- Phase 4D: live guest transport and owner controls. No pilot activation.
BEGIN;
CREATE OR REPLACE FUNCTION public.dine_in_live_meal_options(_token uuid,_slug text,_secret uuid,_product uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND OR NOT public.dine_in_live_enabled(v.seller_id) OR NOT EXISTS(
 SELECT 1 FROM public.products p WHERE p.id=_product AND p.seller_id=v.seller_id AND p.product_type='food' AND p.approval_status='approved' AND p.stock>0)
 THEN RAISE EXCEPTION 'Meal unavailable'; END IF;
 RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'min_choices',g.min_choices,'max_choices',g.max_choices,
 'choices',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'price_adjustment',c.price_adjustment) ORDER BY c.sort_order,c.id)
 FROM public.food_option_choices c WHERE c.group_id=g.id AND c.is_active),'[]'::jsonb)) ORDER BY g.sort_order,g.id)
 FROM public.food_option_groups g WHERE g.product_id=_product AND g.is_active),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.dine_in_live_meal_quote(_token uuid,_slug text,_secret uuid,_product uuid,_choices uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND OR NOT public.dine_in_live_enabled(v.seller_id) OR NOT EXISTS(
 SELECT 1 FROM public.products p WHERE p.id=_product AND p.seller_id=v.seller_id AND p.product_type='food' AND p.approval_status='approved' AND p.stock>0)
 THEN RAISE EXCEPTION 'Meal unavailable'; END IF;
 RETURN public.dine_in_category_quote(v.table_id,_product,_choices);
END $$;


-- Recover an existing bill even if the guest device or QR credential is gone.
CREATE OR REPLACE FUNCTION public.dine_in_live_owner_request_bill(_visit uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); DECLARE b public.dine_in_live_bills%ROWTYPE; DECLARE o public.dine_in_live_orders%ROWTYPE; DECLARE due numeric; DECLARE ids uuid[];
BEGIN
 SELECT * INTO o FROM public.dine_in_live_orders x WHERE x.visit_id=_visit AND x.seller_id=actor ORDER BY x.created_at LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Bill unavailable'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=actor FOR UPDATE;
 PERFORM 1 FROM public.dine_in_tables WHERE id=o.table_id FOR UPDATE;
 SELECT * INTO b FROM public.dine_in_live_bills WHERE visit_id=_visit AND seller_id=actor;
 IF FOUND THEN RETURN to_jsonb(b)-'received_by'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=actor AND cash_enabled) THEN RAISE EXCEPTION 'Cash checkout disabled'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_live_orders x WHERE x.visit_id=_visit AND x.seller_id=actor AND x.state NOT IN ('served','cancelled')) THEN RAISE EXCEPTION 'Wait until orders are served or cancelled'; END IF;
 SELECT sum(x.total),array_agg(x.id ORDER BY x.id) INTO due,ids FROM public.dine_in_live_orders x WHERE x.visit_id=_visit AND x.seller_id=actor AND x.state='served';
 IF due IS NULL OR due<=0 THEN RAISE EXCEPTION 'No served orders'; END IF;
 INSERT INTO public.dine_in_live_bills(visit_id,seller_id,table_id,table_label,amount,order_ids)
 VALUES(_visit,actor,o.table_id,o.table_label,due,ids) RETURNING * INTO b;
 RETURN to_jsonb(b)-'received_by';
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_live_guest_status(_token uuid,_slug text,_secret uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('visit_id',v.visit_id,'enabled',public.dine_in_live_enabled(v.seller_id),'momo_enabled',false,
 'orders',COALESCE((SELECT jsonb_agg(to_jsonb(o)-'requested_items'-'seller_id' ORDER BY o.created_at) FROM public.dine_in_live_orders o WHERE o.visit_id=v.visit_id AND o.seller_id=v.seller_id),'[]'::jsonb),
 'bill',(SELECT to_jsonb(b)-'seller_id'-'received_by' FROM public.dine_in_live_bills b WHERE b.visit_id=v.visit_id AND b.seller_id=v.seller_id),
 'receipt',(SELECT jsonb_build_object('method',b.state,'meal_total',b.amount,'provider_fee',CASE WHEN b.state='momo_received' THEN m.customer_fee ELSE 0 END,'total_paid',CASE WHEN b.state='momo_received' THEN m.collection_amount ELSE b.amount END,'paid_at',b.received_at,'reference',CASE WHEN b.state='momo_received' THEN m.reference ELSE b.visit_id::text END)
 FROM public.dine_in_live_bills b LEFT JOIN public.dine_in_momo_intents m ON m.visit_id=b.visit_id AND m.state='paid' WHERE b.visit_id=v.visit_id AND b.seller_id=v.seller_id AND (b.state='cash_received' OR (b.state='momo_received' AND m.reference IS NOT NULL))));
END $$;
-- Always include unresolved visits even if newer settled orders fill the history.
CREATE OR REPLACE FUNCTION public.dine_in_live_owner_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH own_orders AS (
 SELECT o.* FROM public.dine_in_live_orders o WHERE o.seller_id=auth.uid()
 ), recent AS (
 SELECT id FROM own_orders ORDER BY created_at DESC LIMIT 100
 ), visible AS (
 SELECT o.* FROM own_orders o WHERE o.id IN (SELECT id FROM recent) OR (
 EXISTS(SELECT 1 FROM own_orders x WHERE x.visit_id=o.visit_id AND x.state<>'cancelled')
 AND NOT EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=o.visit_id AND b.seller_id=auth.uid() AND b.state IN ('cash_received','momo_received')))
 ), own_bills AS (
 SELECT b.* FROM public.dine_in_live_bills b WHERE b.seller_id=auth.uid() AND (b.state='requested' OR EXISTS(SELECT 1 FROM visible o WHERE o.visit_id=b.visit_id))
 )
 SELECT jsonb_build_object('enabled',public.dine_in_live_enabled(auth.uid()),'momo_enabled',false,
 'orders',COALESCE((SELECT jsonb_agg(to_jsonb(o)-'requested_items' ORDER BY o.created_at DESC) FROM visible o),'[]'::jsonb),
 'bills',COALESCE((SELECT jsonb_agg(to_jsonb(b)||jsonb_build_object('momo_state',(SELECT m.state FROM public.dine_in_momo_intents m WHERE m.visit_id=b.visit_id AND m.seller_id=auth.uid())) ORDER BY b.requested_at DESC) FROM own_bills b),'[]'::jsonb));
$$;
REVOKE ALL ON FUNCTION public.dine_in_live_meal_options(uuid,text,uuid,uuid),public.dine_in_live_meal_quote(uuid,text,uuid,uuid,uuid[]),public.dine_in_live_owner_request_bill(uuid),public.dine_in_submit_live_order(uuid,text,uuid,uuid,jsonb),public.dine_in_live_request_cash_bill(uuid,text,uuid),public.dine_in_live_owner_advance(uuid,text),public.dine_in_live_owner_cash_received(uuid,numeric) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_live_meal_options(uuid,text,uuid,uuid),public.dine_in_live_meal_quote(uuid,text,uuid,uuid,uuid[]),public.dine_in_submit_live_order(uuid,text,uuid,uuid,jsonb),public.dine_in_live_request_cash_bill(uuid,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_live_owner_request_bill(uuid),public.dine_in_live_owner_advance(uuid,text),public.dine_in_live_owner_cash_received(uuid,numeric) TO authenticated;
COMMIT;
SELECT NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled OR momo_enabled) AS live_disabled,
 NOT has_function_privilege('anon','public.dine_in_submit_live_order(uuid,text,uuid,uuid,jsonb)','EXECUTE') AND NOT has_function_privilege('authenticated','public.dine_in_submit_live_order(uuid,text,uuid,uuid,jsonb)','EXECUTE') AS direct_guest_write_blocked,
 has_function_privilege('service_role','public.dine_in_submit_live_order(uuid,text,uuid,uuid,jsonb)','EXECUTE') AS trusted_guest_transport,
 NOT has_function_privilege('anon','public.dine_in_live_owner_request_bill(uuid)','EXECUTE') AND has_function_privilege('authenticated','public.dine_in_live_owner_request_bill(uuid)','EXECUTE') AS owner_controls_available,
 NOT has_table_privilege('authenticated','public.dine_in_live_orders','INSERT') AS direct_table_write_blocked,
 NOT has_table_privilege('anon','public.dine_in_live_bills','SELECT') AS bills_private,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_orders) AS no_live_orders;
