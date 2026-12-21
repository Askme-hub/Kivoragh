-- Restaurant team rollback test. No provider calls or persistent orders.
BEGIN;
DO $$
DECLARE p record; DECLARE second_user uuid; DECLARE choice_ids uuid[]; DECLARE q jsonb; DECLARE items jsonb;
BEGIN
 IF EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) OR EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled OR momo_enabled) OR EXISTS(SELECT 1 FROM public.dine_in_live_orders) OR EXISTS(SELECT 1 FROM public.dine_in_direct_requests) OR EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE direct_enabled OR sms_enabled OR staff_enabled OR prepaid_enabled) OR EXISTS(SELECT 1 FROM public.dining_team) THEN RAISE EXCEPTION 'Disable existing pilot before rollback test'; END IF;
 SELECT pr.id,pr.seller_id,pr.stock,s.slug INTO p FROM public.products pr
 JOIN public.seller_profiles s ON s.user_id=pr.seller_id
 JOIN public.storefront_product_prices v ON v.id=pr.id
 WHERE pr.product_type='food' AND pr.approval_status='approved' AND pr.stock>0 AND s.status='approved'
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
INSERT INTO public.restaurant_plan_assignments(seller_id,plan_id,plan_name,table_limit,features,expires_at,revoked)
 VALUES(current_setting('kitchen_test.owner')::uuid,'professional','Rollback test',200,'{"guest_ordering":true,"kitchen":true,"custom_pricing":true}',now()+interval '1 day',false)
 ON CONFLICT(seller_id) DO UPDATE SET plan_id=excluded.plan_id,plan_name=excluded.plan_name,table_limit=excluded.table_limit,features=excluded.features,expires_at=excluded.expires_at,revoked=false;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid; DECLARE tok uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.owner'),'role','authenticated')::text,true);
 PERFORM public.dine_in_save_services(true,true);
 tid:=public.dine_in_save_table(NULL,'DIRECT-TEST-'||left(gen_random_uuid()::text,8),'indoor','Test',true);
 SELECT qr_token INTO tok FROM public.dine_in_tables WHERE id=tid;
 PERFORM set_config('kitchen_test.table',tid::text,true);
 PERFORM set_config('kitchen_test.token',tok::text,true);
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$
DECLARE denied boolean:=false;
BEGIN
 IF EXISTS(SELECT 1 FROM public.dine_in_direct_table(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'))) THEN RAISE EXCEPTION 'Disabled table exposed'; END IF;
 BEGIN PERFORM public.dine_in_direct_submit(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'),current_setting('kitchen_test.request')::uuid,current_setting('kitchen_test.secret')::uuid,'Test guest','233200000001',current_setting('kitchen_test.items')::jsonb);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Restaurant ordering unavailable' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Disabled request accepted'; END IF;
END $$;
RESET ROLE;
INSERT INTO public.dine_in_live_config(seller_id,ordering_enabled,cash_enabled,direct_enabled)
 VALUES(current_setting('kitchen_test.owner')::uuid,true,true,true)
 ON CONFLICT(seller_id) DO UPDATE SET ordering_enabled=true,cash_enabled=true,direct_enabled=true;
SET LOCAL ROLE service_role;
DO $$
DECLARE tok uuid:=current_setting('kitchen_test.token')::uuid; DECLARE sl text:=current_setting('kitchen_test.slug');
DECLARE sec uuid:=current_setting('kitchen_test.secret')::uuid; DECLARE req uuid:=current_setting('kitchen_test.request')::uuid;
DECLARE items jsonb:=current_setting('kitchen_test.items')::jsonb; DECLARE denied boolean:=false; DECLARE st jsonb; DECLARE req2 uuid:=gen_random_uuid();
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_direct_table(tok,sl)) OR EXISTS(SELECT 1 FROM public.dine_in_direct_table(tok,sl||'-wrong')) THEN RAISE EXCEPTION 'QR scope failed'; END IF;
 IF jsonb_typeof(public.dine_in_direct_options(tok,sl,(items->0->>'product_id')::uuid)) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Options unavailable'; END IF;
 BEGIN PERFORM public.dine_in_direct_submit(tok,sl,gen_random_uuid(),sec,'Test guest','233200000001',jsonb_set(items,'{0,unit_price}',to_jsonb((items->0->>'unit_price')::numeric+1)));
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Meal price or stock changed' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Price tamper accepted'; END IF;
 IF public.dine_in_direct_submit(tok,sl,req,sec,'Test guest','233200000001',items) IS DISTINCT FROM req
 OR public.dine_in_direct_submit(tok,sl,req,sec,'Test guest','233200000001',items) IS DISTINCT FROM req THEN RAISE EXCEPTION 'Retry failed'; END IF;
 st:=public.dine_in_direct_status(req,sec);
 IF st->>'state' IS DISTINCT FROM 'pending' OR st ? 'phone' OR st ? 'customer_name' OR public.dine_in_direct_status(req,gen_random_uuid()) IS NOT NULL THEN RAISE EXCEPTION 'Guest isolation failed'; END IF;
 IF public.dine_in_direct_submit(tok,sl,req2,gen_random_uuid(),'Second test','233200000002',items) IS DISTINCT FROM req2 THEN RAISE EXCEPTION 'Second request failed'; END IF;
 PERFORM set_config('direct.test.second',req2::text,true);
 IF public.dine_in_direct_submit(tok,sl,gen_random_uuid(),gen_random_uuid(),'Third test','233200000003',items) IS NULL THEN RAISE EXCEPTION 'Third request unavailable'; END IF;
 denied:=false;
 BEGIN PERFORM public.dine_in_direct_submit(tok,sl,gen_random_uuid(),gen_random_uuid(),'Fourth test','233200000004',items); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Too many requests; ask staff' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Table request rate limit failed'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT stock FROM public.products WHERE id=current_setting('kitchen_test.product')::uuid) IS DISTINCT FROM current_setting('kitchen_test.stock')::int
 OR EXISTS(SELECT 1 FROM public.dine_in_live_orders) OR EXISTS(SELECT 1 FROM public.dine_in_checkins WHERE table_id=current_setting('kitchen_test.table')::uuid) THEN RAISE EXCEPTION 'Unconfirmed order reserved stock or started a visit'; END IF;
END $$;
UPDATE public.restaurant_subscription_plans SET staff_limit=1 WHERE id='professional';
SET LOCAL ROLE authenticated;
DO $$
DECLARE shop uuid:=current_setting('kitchen_test.owner')::uuid; worker uuid:=current_setting('kitchen_test.other')::uuid;
 req uuid:=current_setting('kitchen_test.request')::uuid; mid uuid; refused boolean; q jsonb;
 due numeric:=(current_setting('kitchen_test.items')::jsonb->0->>'unit_price')::numeric;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',shop::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',shop,'role','authenticated')::text,true);
 IF mid IS NOT NULL THEN PERFORM public.dining_team_manage('remove',mid,NULL,NULL); END IF;
 PERFORM public.dining_team_manage('invite',worker,'Team test','waiter');
 mid:=(public.dining_team_list(true)->'members'->0->>'id')::uuid;
 IF mid IS NULL THEN RAISE EXCEPTION 'Invite missing'; END IF;
 refused:=false;
 BEGIN PERFORM public.dining_team_queue(mid); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Owner used staff membership'; END IF;
 PERFORM set_config('request.jwt.claim.sub',worker::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',worker,'role','authenticated')::text,true);
 refused:=false;
 BEGIN PERFORM public.dining_team_queue(mid); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Pending membership used'; END IF;
 PERFORM public.dining_team_manage('accept',mid,NULL,NULL);
 refused:=false;
 BEGIN PERFORM public.dining_team_queue(mid); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Pilot guard failed'; END IF;
 PERFORM set_config('team.mid',mid::text,true);
END $$;
RESET ROLE;
UPDATE public.dine_in_live_config SET staff_enabled=true WHERE seller_id=current_setting('kitchen_test.owner')::uuid;
SET LOCAL ROLE authenticated;
DO $$
DECLARE shop uuid:=current_setting('kitchen_test.owner')::uuid; worker uuid:=current_setting('kitchen_test.other')::uuid;
 req uuid:=current_setting('kitchen_test.request')::uuid; mid uuid; refused boolean; q jsonb;
 due numeric:=(current_setting('kitchen_test.items')::jsonb->0->>'unit_price')::numeric;
BEGIN
 mid:=current_setting('team.mid')::uuid;
 PERFORM set_config('request.jwt.claim.sub',worker::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',worker,'role','authenticated')::text,true);
 q:=public.dining_team_queue(mid);
 IF jsonb_array_length(q)<>3 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(q) x WHERE x->>'phone'='233200000001') THEN RAISE EXCEPTION 'Waiter queue incorrect'; END IF;
 refused:=false;
 BEGIN PERFORM public.dining_team_action(mid,req,'ready',NULL); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Waiter cooked meal'; END IF;
 refused:=false;
 BEGIN PERFORM public.dining_team_manage('remove',mid,NULL,NULL); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Staff modified owner settings'; END IF;
 PERFORM public.dining_team_action(mid,req,'accept',NULL);
 refused:=false;
 BEGIN PERFORM public.dining_team_action(mid,req,'accept',NULL); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Duplicate acceptance'; END IF;
 PERFORM set_config('request.jwt.claim.sub',shop::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',shop,'role','authenticated')::text,true);
 IF mid IS NOT NULL THEN PERFORM public.dining_team_manage('remove',mid,NULL,NULL); END IF;
 PERFORM public.dining_team_manage('invite',worker,'Team test','kitchen');
 mid:=(public.dining_team_list(true)->'members'->0->>'id')::uuid;
 IF mid IS NULL THEN RAISE EXCEPTION 'Invite missing'; END IF;
 refused:=false;
 BEGIN PERFORM public.dining_team_queue(mid); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Owner used staff membership'; END IF;
 PERFORM set_config('request.jwt.claim.sub',worker::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',worker,'role','authenticated')::text,true);
 refused:=false;
 BEGIN PERFORM public.dining_team_queue(mid); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Pending membership used'; END IF;
 PERFORM public.dining_team_manage('accept',mid,NULL,NULL);
 refused:=false;
 BEGIN PERFORM public.dining_team_queue(current_setting('team.mid')::uuid); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Revoked access still works'; END IF;
 q:=public.dining_team_queue(mid);
 IF jsonb_array_length(q)<>1 OR q->0->>'state' IS DISTINCT FROM 'accepted' OR q->0->>'phone' IS NOT NULL OR q->0->>'name' IS NOT NULL OR q->0->>'total' IS NOT NULL THEN RAISE EXCEPTION 'Kitchen projection failed'; END IF;
 refused:=false;
 BEGIN PERFORM public.dining_team_action(mid,req,'served',NULL); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Kitchen served meal'; END IF;
 refused:=false;
 BEGIN PERFORM public.dining_team_action(mid,req,'cash',due); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Kitchen recorded cash'; END IF;
 PERFORM public.dining_team_action(mid,req,'preparing',NULL);
 PERFORM public.dining_team_action(mid,req,'ready',NULL);
 PERFORM set_config('request.jwt.claim.sub',shop::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',shop,'role','authenticated')::text,true);
 IF mid IS NOT NULL THEN PERFORM public.dining_team_manage('remove',mid,NULL,NULL); END IF;
 PERFORM public.dining_team_manage('invite',worker,'Team test','cashier');
 mid:=(public.dining_team_list(true)->'members'->0->>'id')::uuid;
 IF mid IS NULL THEN RAISE EXCEPTION 'Invite missing'; END IF;
 refused:=false;
 BEGIN PERFORM public.dining_team_queue(mid); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Owner used staff membership'; END IF;
 PERFORM set_config('request.jwt.claim.sub',worker::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',worker,'role','authenticated')::text,true);
 refused:=false;
 BEGIN PERFORM public.dining_team_queue(mid); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Pending membership used'; END IF;
 PERFORM public.dining_team_manage('accept',mid,NULL,NULL);
 refused:=false;
 BEGIN PERFORM public.dining_team_action(mid,req,'cash',due); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Early cash accepted'; END IF;
 PERFORM set_config('request.jwt.claim.sub',shop::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',shop,'role','authenticated')::text,true);
 IF mid IS NOT NULL THEN PERFORM public.dining_team_manage('remove',mid,NULL,NULL); END IF;
 PERFORM public.dining_team_manage('invite',worker,'Team test','waiter');
 mid:=(public.dining_team_list(true)->'members'->0->>'id')::uuid;
 IF mid IS NULL THEN RAISE EXCEPTION 'Invite missing'; END IF;
 refused:=false;
 BEGIN PERFORM public.dining_team_queue(mid); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Owner used staff membership'; END IF;
 PERFORM set_config('request.jwt.claim.sub',worker::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',worker,'role','authenticated')::text,true);
 refused:=false;
 BEGIN PERFORM public.dining_team_queue(mid); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Pending membership used'; END IF;
 PERFORM public.dining_team_manage('accept',mid,NULL,NULL);
 PERFORM public.dining_team_action(mid,req,'served',NULL);
 refused:=false;
 BEGIN PERFORM public.dining_team_action(mid,req,'cash',due); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Waiter recorded cash'; END IF;
 PERFORM set_config('request.jwt.claim.sub',shop::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',shop,'role','authenticated')::text,true);
 IF mid IS NOT NULL THEN PERFORM public.dining_team_manage('remove',mid,NULL,NULL); END IF;
 PERFORM public.dining_team_manage('invite',worker,'Team test','cashier');
 mid:=(public.dining_team_list(true)->'members'->0->>'id')::uuid;
 IF mid IS NULL THEN RAISE EXCEPTION 'Invite missing'; END IF;
 refused:=false;
 BEGIN PERFORM public.dining_team_queue(mid); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Owner used staff membership'; END IF;
 PERFORM set_config('request.jwt.claim.sub',worker::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',worker,'role','authenticated')::text,true);
 refused:=false;
 BEGIN PERFORM public.dining_team_queue(mid); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Pending membership used'; END IF;
 PERFORM public.dining_team_manage('accept',mid,NULL,NULL);
 q:=public.dining_team_queue(mid);
 IF jsonb_array_length(q)<>1 OR (q->0->>'total')::numeric IS DISTINCT FROM due THEN RAISE EXCEPTION 'Cash queue failed'; END IF;
 refused:=false;
 BEGIN PERFORM public.dining_team_action(mid,req,'cash',due+1); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Wrong amount accepted'; END IF;
 PERFORM set_config('team.cashier',mid::text,true);
END $$;
RESET ROLE;
SAVEPOINT pending_check;
INSERT INTO public.dine_in_prepay(request_id,table_id,seller_id,slug,fee,amount,payer_digest,channel)
SELECT id,table_id,seller_id,current_setting('kitchen_test.slug'),0,total,repeat('a',64),'MTN'
FROM public.dine_in_direct_requests WHERE id=current_setting('kitchen_test.request')::uuid;
SET LOCAL ROLE authenticated;
DO $$
DECLARE mid uuid:=current_setting('team.cashier')::uuid; req uuid:=current_setting('kitchen_test.request')::uuid;
 due numeric:=(current_setting('kitchen_test.items')::jsonb->0->>'unit_price')::numeric; refused boolean:=false;
BEGIN
 IF jsonb_array_length(public.dining_team_queue(mid))<>0 THEN RAISE EXCEPTION 'Cash shown while MoMo pending'; END IF;
 BEGIN PERFORM public.dining_team_action(mid,req,'cash',due); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Cash accepted while MoMo pending'; END IF;
END $$;
RESET ROLE;
ROLLBACK TO SAVEPOINT pending_check;
SET LOCAL ROLE authenticated;
DO $$
DECLARE mid uuid:=current_setting('team.cashier')::uuid; req uuid:=current_setting('kitchen_test.request')::uuid;
 due numeric:=(current_setting('kitchen_test.items')::jsonb->0->>'unit_price')::numeric; refused boolean:=false;
BEGIN
 PERFORM public.dining_team_action(mid,req,'cash',due);
 refused:=false;
 BEGIN PERFORM public.dining_team_action(mid,req,'cash',due); EXCEPTION WHEN raise_exception THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'Double cash accepted'; END IF;
 IF jsonb_array_length(public.dining_team_queue(mid))<>0 THEN RAISE EXCEPTION 'Settled ticket visible'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT count(*) FROM public.dine_in_live_bills WHERE state='cash_received' AND received_by=current_setting('kitchen_test.other')::uuid)<>1
 OR (SELECT count(*) FROM public.dining_team_events WHERE target=current_setting('kitchen_test.request')::uuid AND actor=current_setting('kitchen_test.other')::uuid)<>5
 OR (SELECT stock FROM public.products WHERE id=current_setting('kitchen_test.product')::uuid) IS DISTINCT FROM current_setting('kitchen_test.stock')::int-1
 THEN RAISE EXCEPTION 'Audit, cash or inventory mismatch'; END IF;
END $$;
ROLLBACK;
SELECT true AS disabled_gate,true AS invite_guard,true AS role_checks,true AS kitchen_private,true AS revoked_blocked,
 true AS cash_after_service,true AS momo_overlap_blocked,true AS exact_cash,true AS staff_audit,true AS stock_once,
 NOT EXISTS(SELECT 1 FROM public.dining_team) AS no_members,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_orders) AS no_orders,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE staff_enabled OR direct_enabled OR ordering_enabled OR momo_enabled OR prepaid_enabled OR sms_enabled) AS pilots_disabled;
