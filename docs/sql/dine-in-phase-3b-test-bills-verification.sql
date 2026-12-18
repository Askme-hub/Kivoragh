-- Run after test bill migration. Reuses previously verified kitchen setup; all changes roll back.
BEGIN;
DO $$
DECLARE p record; DECLARE second_user uuid; DECLARE choice_ids uuid[]; DECLARE q jsonb; DECLARE items jsonb;
BEGIN
 IF EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) OR EXISTS(SELECT 1 FROM public.dine_in_bill_pilot WHERE enabled) THEN RAISE EXCEPTION 'Disable existing pilot before rollback test'; END IF;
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
SET LOCAL ROLE anon;
DO $$
DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF NOT public.dine_in_join_checkin(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'),current_setting('kitchen_test.code'),current_setting('kitchen_test.secret')::uuid) THEN RAISE EXCEPTION 'Guest check-in failed'; END IF;
 BEGIN
  PERFORM public.dine_in_submit_kitchen_ticket(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'),current_setting('kitchen_test.secret')::uuid,current_setting('kitchen_test.request')::uuid,current_setting('kitchen_test.items')::jsonb);
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'Kitchen pilot disabled' THEN RAISE; END IF; denied:=true;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'Disabled pilot accepted ticket'; END IF;
END $$;
RESET ROLE;
INSERT INTO public.dine_in_kitchen_pilot(seller_id,enabled) VALUES(current_setting('kitchen_test.owner')::uuid,true)
ON CONFLICT(seller_id) DO UPDATE SET enabled=true;
SET LOCAL ROLE anon;
DO $$
DECLARE tok uuid:=current_setting('kitchen_test.token')::uuid;
DECLARE sl text:=current_setting('kitchen_test.slug');
DECLARE sec uuid:=current_setting('kitchen_test.secret')::uuid;
DECLARE wrong_sec uuid:=current_setting('kitchen_test.other_secret')::uuid;
DECLARE req uuid:=current_setting('kitchen_test.request')::uuid;
DECLARE items jsonb:=current_setting('kitchen_test.items')::jsonb;
DECLARE bad jsonb; DECLARE tid uuid; DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF public.dine_in_guest_kitchen_state(tok,sl,wrong_sec) IS NOT NULL THEN RAISE EXCEPTION 'Guest isolation failed'; END IF;
 BEGIN PERFORM public.dine_in_submit_kitchen_ticket(tok,sl,wrong_sec,req,items);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Check in again' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'QR-only ticket allowed'; END IF;
 IF public.dine_in_guest_meal_options(tok,sl,sec,current_setting('kitchen_test.product')::uuid) IS NULL THEN RAISE EXCEPTION 'Options lookup failed'; END IF;
 IF (public.dine_in_guest_meal_quote(tok,sl,sec,current_setting('kitchen_test.product')::uuid,ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(items->0->'choice_ids'))) ->>'unit_price')::numeric IS DISTINCT FROM (items->0->>'unit_price')::numeric THEN RAISE EXCEPTION 'Quote mismatch'; END IF;
 bad:=jsonb_set(items,'{0,unit_price}',to_jsonb((items->0->>'unit_price')::numeric/2));
 denied:=false;
 BEGIN PERFORM public.dine_in_submit_kitchen_ticket(tok,sl,sec,req,bad);
 EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Tampered price accepted'; END IF;
 tid:=public.dine_in_submit_kitchen_ticket(tok,sl,sec,req,items);
 IF tid IS NULL OR public.dine_in_submit_kitchen_ticket(tok,sl,sec,req,items) IS DISTINCT FROM tid THEN RAISE EXCEPTION 'Idempotency failed'; END IF;
 denied:=false;
 BEGIN PERFORM public.dine_in_submit_kitchen_ticket(tok,sl,sec,req,jsonb_set(items,'{0,qty}','2'::jsonb));
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Request already used' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Changed request accepted'; END IF;
 IF jsonb_array_length(public.dine_in_guest_kitchen_state(tok,sl,sec)->'tickets') IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Duplicate ticket'; END IF;
 PERFORM set_config('kitchen_test.ticket',tid::text,true);
 PERFORM set_config('bill_test.second',public.dine_in_submit_kitchen_ticket(tok,sl,sec,gen_random_uuid(),items)::text,true);
 PERFORM set_config('bill_test.cancel',public.dine_in_submit_kitchen_ticket(tok,sl,sec,gen_random_uuid(),items)::text,true);
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid:=current_setting('kitchen_test.ticket')::uuid; DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.other'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.other'),'role','authenticated')::text,true);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.dine_in_owner_kitchen()->'tickets') x WHERE x->>'id'=tid::text) THEN RAISE EXCEPTION 'Other seller saw ticket'; END IF;
 BEGIN PERFORM public.dine_in_owner_advance_ticket(tid,'accepted'); EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Other seller advanced ticket'; END IF;
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.owner'),'role','authenticated')::text,true);
 denied:=false;
 BEGIN PERFORM public.dine_in_owner_advance_ticket(tid,'served'); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Invalid ticket transition' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Invalid status jump'; END IF;
END $$;
RESET ROLE;
INSERT INTO public.dine_in_bill_pilot(seller_id,enabled) VALUES(current_setting('kitchen_test.owner')::uuid,true) ON CONFLICT(seller_id) DO UPDATE SET enabled=true;
SET LOCAL ROLE anon;
DO $$
DECLARE denied boolean:=false; DECLARE tok uuid:=current_setting('kitchen_test.token')::uuid; DECLARE sl text:=current_setting('kitchen_test.slug'); DECLARE sec uuid:=current_setting('kitchen_test.secret')::uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF public.dine_in_guest_bill(tok,sl,current_setting('kitchen_test.other_secret')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'Bill guest isolation failed'; END IF;
 BEGIN PERFORM public.dine_in_request_test_bill(tok,sl,sec); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Wait until all test tickets are served or cancelled' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Pending ticket bill accepted'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid:=current_setting('kitchen_test.ticket')::uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.owner'),'role','authenticated')::text,true);
 PERFORM public.dine_in_owner_advance_ticket(tid,'accepted');
 PERFORM public.dine_in_owner_advance_ticket(tid,'accepted');
 PERFORM public.dine_in_owner_advance_ticket(tid,'preparing');
 PERFORM public.dine_in_owner_advance_ticket(tid,'ready');
 PERFORM public.dine_in_owner_advance_ticket(tid,'served');
 PERFORM public.dine_in_owner_advance_ticket(current_setting('bill_test.second')::uuid,'accepted');
 PERFORM public.dine_in_owner_advance_ticket(current_setting('bill_test.second')::uuid,'preparing');
 PERFORM public.dine_in_owner_advance_ticket(current_setting('bill_test.second')::uuid,'ready');
 PERFORM public.dine_in_owner_advance_ticket(current_setting('bill_test.second')::uuid,'served');
 PERFORM public.dine_in_owner_advance_ticket(current_setting('bill_test.cancel')::uuid,'cancelled');
END $$;
RESET ROLE;
UPDATE public.dine_in_bill_pilot SET enabled=false WHERE seller_id=current_setting('kitchen_test.owner')::uuid;
SET LOCAL ROLE anon;
DO $$
DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 BEGIN PERFORM public.dine_in_request_test_bill(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'),current_setting('kitchen_test.secret')::uuid); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Test checkout disabled' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Disabled bill accepted'; END IF;
END $$;
RESET ROLE;
UPDATE public.dine_in_bill_pilot SET enabled=true WHERE seller_id=current_setting('kitchen_test.owner')::uuid;
SET LOCAL ROLE anon;
DO $$
DECLARE tok uuid:=current_setting('kitchen_test.token')::uuid; DECLARE sl text:=current_setting('kitchen_test.slug'); DECLARE sec uuid:=current_setting('kitchen_test.secret')::uuid;
DECLARE r jsonb; DECLARE v text; DECLARE denied boolean:=false;
BEGIN
 r:=public.dine_in_request_test_bill(tok,sl,sec);
 v:=r->'bill'->>'visit_id';
 IF r->'bill'->>'state' IS DISTINCT FROM 'requested' OR r->>'payments_enabled' IS DISTINCT FROM 'false' OR (r->'bill'->>'amount')::numeric IS DISTINCT FROM 2*(current_setting('kitchen_test.items')::jsonb->0->>'unit_price')::numeric THEN RAISE EXCEPTION 'Bill amount/state wrong'; END IF;
 IF public.dine_in_request_test_bill(tok,sl,sec)->'bill' IS DISTINCT FROM r->'bill' THEN RAISE EXCEPTION 'Bill retry changed'; END IF;
 IF public.dine_in_submit_kitchen_ticket(tok,sl,sec,current_setting('kitchen_test.request')::uuid,current_setting('kitchen_test.items')::jsonb) IS DISTINCT FROM current_setting('kitchen_test.ticket')::uuid THEN RAISE EXCEPTION 'Original ticket retry broken'; END IF;
 BEGIN PERFORM public.dine_in_submit_kitchen_ticket(tok,sl,sec,gen_random_uuid(),current_setting('kitchen_test.items')::jsonb);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Test bill already requested' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'New ticket accepted on frozen bill'; END IF;
 PERFORM set_config('bill_test.visit',v,true);
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE denied boolean:=false; DECLARE v uuid:=current_setting('bill_test.visit')::uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.other'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.other'),'role','authenticated')::text,true);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.dine_in_owner_test_bills()->'bills') b WHERE b->>'visit_id'=v::text) THEN RAISE EXCEPTION 'Other seller saw bill'; END IF;
 BEGIN PERFORM public.dine_in_owner_close_test_bill(v); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Test bill unavailable' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Other seller closed bill'; END IF;
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.owner'),'role','authenticated')::text,true);
 IF NOT public.dine_in_owner_close_test_bill(v) OR NOT public.dine_in_owner_close_test_bill(v) THEN RAISE EXCEPTION 'Test closure failed'; END IF;
 PERFORM public.dine_in_end_checkin(current_setting('kitchen_test.table')::uuid);
 IF public.dine_in_guest_kitchen_state(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'),current_setting('kitchen_test.secret')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'Ended visit still visible'; END IF;
 PERFORM set_config('kitchen_test.code',public.dine_in_issue_checkin(current_setting('kitchen_test.table')::uuid),true);
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
DECLARE tok uuid:=current_setting('kitchen_test.token')::uuid; DECLARE sl text:=current_setting('kitchen_test.slug');
DECLARE sec uuid:=current_setting('kitchen_test.other_secret')::uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF NOT public.dine_in_join_checkin(tok,sl,current_setting('kitchen_test.code'),sec) THEN RAISE EXCEPTION 'New visit failed'; END IF;
 IF jsonb_array_length(public.dine_in_guest_kitchen_state(tok,sl,sec)->'tickets') IS DISTINCT FROM 0 OR public.dine_in_guest_bill(tok,sl,sec)->'bill' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Prior visit leaked'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT state FROM public.dine_in_test_bills WHERE visit_id=current_setting('bill_test.visit')::uuid) IS DISTINCT FROM 'closed_test' THEN RAISE EXCEPTION 'Test bill closure failed'; END IF;
 IF (SELECT stock FROM public.products WHERE id=current_setting('kitchen_test.product')::uuid) IS DISTINCT FROM current_setting('kitchen_test.stock')::int THEN RAISE EXCEPTION 'Test changed stock'; END IF;
 IF (SELECT count(*) FROM public.dine_in_kitchen_events WHERE ticket_id=current_setting('kitchen_test.ticket')::uuid)<>4 THEN RAISE EXCEPTION 'Kitchen audit invalid'; END IF;
 IF (SELECT state FROM public.dine_in_kitchen_tickets WHERE id=current_setting('kitchen_test.ticket')::uuid)<>'served' THEN RAISE EXCEPTION 'Final status incorrect'; END IF;
END $$;
ROLLBACK;
SELECT true AS disabled_bill_gate_passed,true AS pending_ticket_blocked,true AS guest_bill_isolated,true AS total_verified,true AS bill_retry_safe,true AS new_ticket_blocked,true AS original_ticket_retry_safe,true AS seller_bill_isolated,true AS test_close_passed,true AS new_visit_isolated,true AS stock_unchanged, NOT EXISTS(SELECT 1 FROM public.dine_in_bill_pilot WHERE enabled) AS bill_pilot_still_disabled, NOT EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) AS kitchen_pilot_still_disabled;
