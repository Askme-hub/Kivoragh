-- Phase 4D actual transport and owner controls rollback test. No provider calls.
BEGIN;
DO $$
DECLARE p record; DECLARE second_user uuid; DECLARE choice_ids uuid[]; DECLARE q jsonb; DECLARE items jsonb;
BEGIN
 IF EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) OR EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled OR momo_enabled) OR EXISTS(SELECT 1 FROM public.dine_in_live_orders) THEN RAISE EXCEPTION 'Disable existing pilot before rollback test'; END IF;
 SELECT pr.id,pr.seller_id,pr.stock,s.slug INTO p FROM public.products pr
 JOIN public.seller_profiles s ON s.user_id=pr.seller_id
 JOIN public.storefront_product_prices v ON v.id=pr.id
 WHERE pr.product_type='food' AND pr.approval_status='approved' AND pr.stock>0 AND s.status='approved'
 AND NOT EXISTS(SELECT 1 FROM public.restaurant_plan_assignments a WHERE a.seller_id=pr.seller_id)
 AND s.slug IS NOT NULL AND btrim(s.slug)<>'' AND v.price>0 AND v.price<=300
 AND (SELECT count(*) FROM public.dine_in_tables t WHERE t.seller_id=pr.seller_id)<200
 AND NOT EXISTS(SELECT 1 FROM public.food_option_groups g WHERE g.product_id=pr.id AND g.is_active AND g.min_choices>(SELECT count(*) FROM public.food_option_choices c WHERE c.group_id=g.id AND c.is_active))
 ORDER BY pr.id LIMIT 1 FOR UPDATE OF pr;
 IF NOT FOUND THEN RAISE EXCEPTION 'No approved in-stock food item available for test'; END IF;
 SELECT id INTO second_user FROM auth.users WHERE id<>p.seller_id LIMIT 1;
 IF second_user IS NULL THEN RAISE EXCEPTION 'Second account required'; END IF;
 INSERT INTO public.food_seller_settings(seller_id,is_food_seller,accepting_orders) VALUES(p.seller_id,true,true)
 ON CONFLICT(seller_id) DO UPDATE SET is_food_seller=true,accepting_orders=true;
 SELECT COALESCE(array_agg(c.id),'{}'::uuid[]) INTO choice_ids FROM public.food_option_groups g
 CROSS JOIN LATERAL(SELECT cc.id FROM public.food_option_choices cc WHERE cc.group_id=g.id AND cc.is_active ORDER BY cc.sort_order,cc.id LIMIT g.min_choices) c
 WHERE g.product_id=p.id AND g.is_active;
 q:=public.quote_food_customization(p.id,choice_ids);
 IF (q->>'unit_price')::numeric>300 THEN RAISE EXCEPTION 'Test meal exceeds pilot cap'; END IF;
 items:=jsonb_build_array(jsonb_build_object('product_id',p.id,'qty',1,'unit_price',(q->>'unit_price')::numeric,'choice_ids',to_jsonb(choice_ids)));
 PERFORM set_config('kitchen_test.owner',p.seller_id::text,true);
 PERFORM set_config('kitchen_test.other',second_user::text,true);
 PERFORM set_config('kitchen_test.slug',p.slug,true);
 PERFORM set_config('kitchen_test.product',p.id::text,true);
 PERFORM set_config('kitchen_test.stock',p.stock::text,true);
 PERFORM set_config('kitchen_test.items',items::text,true);
 PERFORM set_config('kitchen_test.secret',gen_random_uuid()::text,true);
 PERFORM set_config('kitchen_test.other_secret',gen_random_uuid()::text,true);
 PERFORM set_config('kitchen_test.request',gen_random_uuid()::text,true);
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid; DECLARE tok uuid; DECLARE code text;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.owner'),'role','authenticated')::text,true);
 PERFORM public.dine_in_save_services(true,true);
 tid:=public.dine_in_save_table(NULL,'KITCHEN-TEST-'||left(gen_random_uuid()::text,8),'indoor','Test',true);
 SELECT qr_token INTO tok FROM public.dine_in_tables WHERE id=tid;
 code:=public.dine_in_issue_checkin(tid);
 PERFORM set_config('kitchen_test.table',tid::text,true);
 PERFORM set_config('kitchen_test.token',tok::text,true);
 PERFORM set_config('kitchen_test.code',code,true);
END $$;
RESET ROLE;
DO $$
BEGIN
 IF has_function_privilege('anon','public.dine_in_submit_live_order(uuid,text,uuid,uuid,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.dine_in_submit_live_order(uuid,text,uuid,uuid,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Direct guest call open'; END IF;
 IF NOT has_function_privilege('service_role','public.dine_in_submit_live_order(uuid,text,uuid,uuid,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Service transport missing'; END IF;
END $$;
SET LOCAL ROLE anon;
DO $$
DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF NOT public.dine_in_join_checkin(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'),current_setting('kitchen_test.code'),current_setting('kitchen_test.secret')::uuid) THEN RAISE EXCEPTION 'Check-in failed'; END IF;
END $$;
RESET ROLE;
-- Allow the service test to read scoped guest status; production guest reads use anon.
GRANT EXECUTE ON FUNCTION public.dine_in_live_guest_status(uuid,text,uuid) TO service_role;
SET LOCAL ROLE service_role;
DO $$
DECLARE denied boolean:=false;
BEGIN
 BEGIN PERFORM public.dine_in_submit_live_order(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'),current_setting('kitchen_test.secret')::uuid,current_setting('kitchen_test.request')::uuid,current_setting('kitchen_test.items')::jsonb);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Live restaurant ordering disabled' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Disabled live ordering accepted'; END IF;
END $$;
RESET ROLE;
INSERT INTO public.restaurant_plan_assignments(seller_id,plan_id,plan_name,table_limit,features,expires_at)
 VALUES(current_setting('kitchen_test.owner')::uuid,'professional','Rollback test',200,'{"guest_ordering":true,"kitchen":true,"custom_pricing":true}',now()+interval '1 day');
INSERT INTO public.dine_in_live_config(seller_id,ordering_enabled,cash_enabled) VALUES(current_setting('kitchen_test.owner')::uuid,true,true)
ON CONFLICT(seller_id) DO UPDATE SET ordering_enabled=true,cash_enabled=true;
SET LOCAL ROLE service_role;
DO $$
DECLARE tok uuid:=current_setting('kitchen_test.token')::uuid; DECLARE sl text:=current_setting('kitchen_test.slug'); DECLARE sec uuid:=current_setting('kitchen_test.secret')::uuid; DECLARE req uuid:=current_setting('kitchen_test.request')::uuid;
DECLARE items jsonb:=current_setting('kitchen_test.items')::jsonb; DECLARE id uuid; DECLARE denied boolean:=false;
BEGIN
 IF public.dine_in_live_guest_status(tok,sl,current_setting('kitchen_test.other_secret')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'Guest isolation failed'; END IF;
 IF public.dine_in_live_guest_status(tok,sl,sec)->>'visit_id' IS NULL THEN RAISE EXCEPTION 'No visit returned'; END IF;
 IF jsonb_typeof(public.dine_in_live_meal_options(tok,sl,sec,(items->0->>'product_id')::uuid)) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Options missing'; END IF;
 IF (public.dine_in_live_meal_quote(tok,sl,sec,(items->0->>'product_id')::uuid,ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(items->0->'choice_ids') t(x)))->>'unit_price')::numeric IS DISTINCT FROM (items->0->>'unit_price')::numeric THEN RAISE EXCEPTION 'Quote mismatch'; END IF;
 BEGIN PERFORM public.dine_in_submit_live_order(tok,sl,sec,req,jsonb_set(items,'{0,unit_price}',to_jsonb((items->0->>'unit_price')::numeric+1))); EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Price manipulation allowed'; END IF;
 id:=public.dine_in_submit_live_order(tok,sl,sec,req,items);
 IF id IS NULL OR public.dine_in_submit_live_order(tok,sl,sec,req,items) IS DISTINCT FROM id THEN RAISE EXCEPTION 'Retry failed'; END IF;
 PERFORM set_config('live_test.first',id::text,true);
 denied:=false;
 BEGIN PERFORM public.dine_in_live_request_cash_bill(tok,sl,sec); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Wait until orders are served or cancelled' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Pending order bill allowed'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT stock FROM public.products WHERE id=current_setting('kitchen_test.product')::uuid) IS DISTINCT FROM current_setting('kitchen_test.stock')::int-1 THEN RAISE EXCEPTION 'Stock reservation incorrect'; END IF;
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE id uuid:=current_setting('live_test.first')::uuid; DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.other'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.other'),'role','authenticated')::text,true);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.dine_in_live_owner_status()->'orders') o WHERE o->>'id'=id::text) THEN RAISE EXCEPTION 'Other seller saw order'; END IF;
 BEGIN PERFORM public.dine_in_live_owner_advance(id,'cancelled'); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Order unavailable' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Other seller cancelled'; END IF;
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.owner'),'role','authenticated')::text,true);
 PERFORM public.dine_in_live_owner_advance(id,'cancelled');
 PERFORM public.dine_in_live_owner_advance(id,'cancelled');
END $$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT stock FROM public.products WHERE id=current_setting('kitchen_test.product')::uuid) IS DISTINCT FROM current_setting('kitchen_test.stock')::int THEN RAISE EXCEPTION 'Cancellation restoration incorrect'; END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE id uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 id:=public.dine_in_submit_live_order(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'),current_setting('kitchen_test.secret')::uuid,gen_random_uuid(),current_setting('kitchen_test.items')::jsonb);
 PERFORM set_config('live_test.second',id::text,true);
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE id uuid:=current_setting('live_test.second')::uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.owner'),'role','authenticated')::text,true);
 PERFORM public.dine_in_live_owner_advance(id,'accepted');
 PERFORM public.dine_in_live_owner_advance(id,'preparing');
 PERFORM public.dine_in_live_owner_advance(id,'ready');
 PERFORM public.dine_in_live_owner_advance(id,'served');
 PERFORM set_config('live_test.recovery_visit',(SELECT o->>'visit_id' FROM jsonb_array_elements(public.dine_in_live_owner_status()->'orders') o WHERE o->>'id'=id::text),true);
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.other'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.other'),'role','authenticated')::text,true);
 BEGIN
  PERFORM public.dine_in_live_owner_request_bill(current_setting('live_test.recovery_visit')::uuid);
  RAISE EXCEPTION 'Other seller created bill';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Bill unavailable' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.owner'),'role','authenticated')::text,true);
 IF public.dine_in_live_owner_request_bill(current_setting('live_test.recovery_visit')::uuid)->>'state' IS DISTINCT FROM 'requested' THEN RAISE EXCEPTION 'Recovery failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$
DECLARE tok uuid:=current_setting('kitchen_test.token')::uuid; DECLARE sl text:=current_setting('kitchen_test.slug'); DECLARE sec uuid:=current_setting('kitchen_test.secret')::uuid; DECLARE r jsonb; DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 r:=public.dine_in_live_request_cash_bill(tok,sl,sec);
 IF public.dine_in_live_guest_status(tok,sl,sec)->'receipt' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Premature receipt'; END IF;
 IF r->>'state' IS DISTINCT FROM 'requested' OR (r->>'amount')::numeric IS DISTINCT FROM (current_setting('kitchen_test.items')::jsonb->0->>'unit_price')::numeric THEN RAISE EXCEPTION 'Cash bill amount wrong'; END IF;
 IF public.dine_in_live_request_cash_bill(tok,sl,sec) IS DISTINCT FROM r THEN RAISE EXCEPTION 'Bill retry failed'; END IF;
 BEGIN PERFORM public.dine_in_submit_live_order(tok,sl,sec,gen_random_uuid(),current_setting('kitchen_test.items')::jsonb); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Dining bill already locked' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'New order accepted after bill'; END IF;
 PERFORM set_config('live_test.visit',r->>'visit_id',true);
 PERFORM set_config('live_test.amount',r->>'amount',true);
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE v uuid:=current_setting('live_test.visit')::uuid; DECLARE amt numeric:=current_setting('live_test.amount')::numeric; DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.other'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.other'),'role','authenticated')::text,true);
 BEGIN PERFORM public.dine_in_live_owner_cash_received(v,amt); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Bill or amount unavailable' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Other seller confirmed cash'; END IF;
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.owner'),'role','authenticated')::text,true);
 denied:=false;
 BEGIN PERFORM public.dine_in_live_owner_cash_received(v,amt+1); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Bill or amount unavailable' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Wrong cash total accepted'; END IF;
 IF NOT public.dine_in_live_owner_cash_received(v,amt) OR NOT public.dine_in_live_owner_cash_received(v,amt) THEN RAISE EXCEPTION 'Cash closure failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
DECLARE r jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 r:=public.dine_in_live_guest_status(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'),current_setting('kitchen_test.secret')::uuid)->'receipt';
 IF r->>'method' IS DISTINCT FROM 'cash_received' OR (r->>'total_paid')::numeric IS DISTINCT FROM current_setting('live_test.amount')::numeric OR (r->>'provider_fee')::numeric IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'Receipt mismatch'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT stock FROM public.products WHERE id=current_setting('kitchen_test.product')::uuid) IS DISTINCT FROM current_setting('kitchen_test.stock')::int-1 THEN RAISE EXCEPTION 'Served stock incorrect'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_live_reservations WHERE order_id IN (current_setting('live_test.first')::uuid,current_setting('live_test.second')::uuid)) THEN RAISE EXCEPTION 'Reservation not cleared'; END IF;
 IF (SELECT count(*) FROM public.dine_in_live_events WHERE order_id=current_setting('live_test.first')::uuid)<>2 OR (SELECT count(*) FROM public.dine_in_live_events WHERE order_id=current_setting('live_test.second')::uuid)<>5 THEN RAISE EXCEPTION 'Order audit incorrect'; END IF;
 IF (SELECT state FROM public.dine_in_live_bills WHERE visit_id=current_setting('live_test.visit')::uuid) IS DISTINCT FROM 'cash_received' THEN RAISE EXCEPTION 'Cash bill not closed'; END IF;
END $$;
ROLLBACK;
SELECT true AS disabled_gate_passed,true AS guest_isolated,true AS price_guard_passed,true AS retry_safe,true AS stock_reserved,true AS cancellation_restores_stock,true AS seller_isolated,true AS pending_bill_blocked,true AS exact_cash_total_guarded,true AS frozen_bill_guarded,true AS owner_recovery_passed,true AS receipt_verified,true AS no_premature_receipt,true AS quote_passed,true AS cash_owner_only,true AS order_audit_passed,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_orders) AS no_orders_persisted,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled OR momo_enabled) AS still_disabled,
 NOT has_function_privilege('anon','public.dine_in_submit_live_order(uuid,text,uuid,uuid,jsonb)','EXECUTE') AS guest_write_still_private;
