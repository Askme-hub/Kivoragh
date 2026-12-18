-- Entire rollback test. Requires phase 3A and dining category pricing.
BEGIN;
DO $$
DECLARE p record; DECLARE other_user uuid; DECLARE choices uuid[]; DECLARE q jsonb;
BEGIN
 IF EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) THEN RAISE EXCEPTION 'Disable pilot before test'; END IF;
 SELECT pr.id,pr.seller_id,s.slug,v.price INTO p FROM public.products pr JOIN public.seller_profiles s ON s.user_id=pr.seller_id
 JOIN public.storefront_product_prices v ON v.id=pr.id
 WHERE pr.product_type='food' AND pr.approval_status='approved' AND pr.stock>0 AND s.status='approved'
 AND s.slug IS NOT NULL AND v.price>0 AND v.price<500
 AND (SELECT count(*) FROM public.dine_in_tables t WHERE t.seller_id=pr.seller_id)<199
 AND (SELECT count(*) FROM public.dine_in_price_categories c WHERE c.seller_id=pr.seller_id)<20
 AND NOT EXISTS(SELECT 1 FROM public.food_option_groups g WHERE g.product_id=pr.id AND g.is_active AND g.min_choices>(SELECT count(*) FROM public.food_option_choices c WHERE c.group_id=g.id AND c.is_active))
 ORDER BY pr.id LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'No approved in-stock food item for test'; END IF;
 SELECT id INTO other_user FROM auth.users WHERE id<>p.seller_id LIMIT 1;
 IF other_user IS NULL THEN RAISE EXCEPTION 'Second account required'; END IF;
 INSERT INTO public.food_seller_settings(seller_id,is_food_seller,accepting_orders) VALUES(p.seller_id,true,true)
 ON CONFLICT(seller_id) DO UPDATE SET is_food_seller=true,accepting_orders=true;
 SELECT COALESCE(array_agg(c.id),'{}'::uuid[]) INTO choices FROM public.food_option_groups g
 CROSS JOIN LATERAL(SELECT cc.id FROM public.food_option_choices cc WHERE cc.group_id=g.id AND cc.is_active ORDER BY cc.sort_order,cc.id LIMIT g.min_choices) c
 WHERE g.product_id=p.id AND g.is_active;
 q:=public.quote_food_customization(p.id,choices);
 IF (q->>'unit_price')::numeric+20>1000 OR (q->>'unit_price')::numeric<0.02 THEN RAISE EXCEPTION 'Test meal outside pilot bounds'; END IF;
 PERFORM set_config('price_test.owner',p.seller_id::text,true);
 PERFORM set_config('price_test.other',other_user::text,true);
 PERFORM set_config('price_test.slug',p.slug,true);
 PERFORM set_config('price_test.product',p.id::text,true);
 PERFORM set_config('price_test.base',(q->>'base_price'),true);
 PERFORM set_config('price_test.extra',(q->>'option_adjustment'),true);
 PERFORM set_config('price_test.choices',to_jsonb(choices)::text,true);
 PERFORM set_config('price_test.secret',gen_random_uuid()::text,true);
 PERFORM set_config('price_test.label','VIP-TEST-'||left(gen_random_uuid()::text,8),true);
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid; DECLARE regular uuid; DECLARE cid uuid; DECLARE old_qr uuid; DECLARE new_qr uuid; DECLARE regular_qr uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('price_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('price_test.owner'),'role','authenticated')::text,true);
 PERFORM public.dine_in_save_services(true,true);
 regular:=public.dine_in_save_table(NULL,'BASE-TEST-'||left(gen_random_uuid()::text,8),'indoor','Test',true);
 tid:=public.dine_in_save_table(NULL,'VIP-TEST-'||left(gen_random_uuid()::text,8),'indoor','Test',true);
 SELECT qr_token INTO old_qr FROM public.dine_in_tables WHERE id=tid;
 SELECT qr_token INTO regular_qr FROM public.dine_in_tables WHERE id=regular;
 cid:=public.dine_in_save_price_category(NULL,current_setting('price_test.label'),20);
 PERFORM public.dine_in_assign_price_category(tid,cid);
 SELECT qr_token INTO new_qr FROM public.dine_in_tables WHERE id=tid;
 IF new_qr=old_qr THEN RAISE EXCEPTION 'QR not rotated'; END IF;
 PERFORM set_config('price_test.cat',cid::text,true);
 PERFORM set_config('price_test.table',tid::text,true);
 PERFORM set_config('price_test.token',new_qr::text,true);
 PERFORM set_config('price_test.old_token',old_qr::text,true);
 PERFORM set_config('price_test.regular_token',regular_qr::text,true);
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
DECLARE pid uuid:=current_setting('price_test.product')::uuid;
DECLARE sl text:=current_setting('price_test.slug');
DECLARE base numeric:=current_setting('price_test.base')::numeric;
DECLARE data jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 data:=public.dine_in_table_prices(current_setting('price_test.regular_token')::uuid,sl,ARRAY[pid]);
 IF (data->'prices'->>pid::text)::numeric IS DISTINCT FROM base THEN RAISE EXCEPTION 'Regular price mismatch'; END IF;
 data:=public.dine_in_table_prices(current_setting('price_test.token')::uuid,sl,ARRAY[pid]);
 IF (data->>'category') IS DISTINCT FROM current_setting('price_test.label') OR (data->'prices'->>pid::text)::numeric IS DISTINCT FROM round(base*1.2,2) THEN RAISE EXCEPTION 'Percentage price mismatch'; END IF;
 IF public.dine_in_table_prices(current_setting('price_test.old_token')::uuid,sl,ARRAY[pid]) IS NOT NULL THEN RAISE EXCEPTION 'Old QR still valid'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE denied boolean:=false; DECLARE cid uuid:=current_setting('price_test.cat')::uuid; DECLARE pid uuid:=current_setting('price_test.product')::uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('price_test.other'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('price_test.other'),'role','authenticated')::text,true);
 BEGIN PERFORM public.dine_in_save_price_override(cid,pid,1); EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Cross seller price edit'; END IF;
 denied:=false;
 BEGIN PERFORM public.dine_in_assign_price_category(current_setting('price_test.table')::uuid,NULL); EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Cross seller category assignment'; END IF;
 PERFORM set_config('request.jwt.claim.sub',current_setting('price_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('price_test.owner'),'role','authenticated')::text,true);
 PERFORM public.dine_in_save_price_override(cid,pid,current_setting('price_test.base')::numeric+20);
 PERFORM set_config('price_test.code',public.dine_in_issue_checkin(current_setting('price_test.table')::uuid),true);
END $$;
RESET ROLE;
INSERT INTO public.dine_in_kitchen_pilot(seller_id,enabled) VALUES(current_setting('price_test.owner')::uuid,true) ON CONFLICT(seller_id) DO UPDATE SET enabled=true;
SET LOCAL ROLE anon;
DO $$
DECLARE tok uuid:=current_setting('price_test.token')::uuid; DECLARE sl text:=current_setting('price_test.slug');
DECLARE pid uuid:=current_setting('price_test.product')::uuid; DECLARE sec uuid:=current_setting('price_test.secret')::uuid;
DECLARE base numeric:=current_setting('price_test.base')::numeric; DECLARE extra numeric:=current_setting('price_test.extra')::numeric;
DECLARE choices jsonb:=current_setting('price_test.choices')::jsonb; DECLARE q jsonb; DECLARE req uuid:=gen_random_uuid();
DECLARE items jsonb; DECLARE ticket uuid; DECLARE denied boolean:=false; DECLARE data jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 data:=public.dine_in_table_prices(tok,sl,ARRAY[pid]);
 IF (data->'prices'->>pid::text)::numeric IS DISTINCT FROM base+20 THEN RAISE EXCEPTION 'Override precedence failed'; END IF;
 IF NOT public.dine_in_join_checkin(tok,sl,current_setting('price_test.code'),sec) THEN RAISE EXCEPTION 'Guest check-in failed'; END IF;
 q:=public.dine_in_guest_meal_quote(tok,sl,sec,pid,ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(choices)));
 IF (q->>'unit_price')::numeric IS DISTINCT FROM base+20+extra OR (q->>'option_adjustment')::numeric IS DISTINCT FROM extra THEN RAISE EXCEPTION 'Customized category quote mismatch'; END IF;
 items:=jsonb_build_array(jsonb_build_object('product_id',pid,'qty',1,'choice_ids',choices,'unit_price',base+extra));
 BEGIN PERFORM public.dine_in_submit_kitchen_ticket(tok,sl,sec,req,items); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Meal price changed; review cart' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Regular price submitted for VIP'; END IF;
 items:=jsonb_set(items,'{0,unit_price}',to_jsonb(base+20+extra));
 ticket:=public.dine_in_submit_kitchen_ticket(tok,sl,sec,req,items);
 IF ticket IS NULL OR public.dine_in_submit_kitchen_ticket(tok,sl,sec,req,items) IS DISTINCT FROM ticket THEN RAISE EXCEPTION 'Ticket retry unsafe'; END IF;
 data:=public.dine_in_guest_kitchen_state(tok,sl,sec);
 IF (data->'tickets'->0->>'dining_category') IS DISTINCT FROM current_setting('price_test.label') OR (data->'tickets'->0->>'total')::numeric IS DISTINCT FROM base+20+extra THEN RAISE EXCEPTION 'Ticket category snapshot incorrect'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE tid uuid:=current_setting('price_test.table')::uuid; DECLARE cid uuid:=current_setting('price_test.cat')::uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('price_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('price_test.owner'),'role','authenticated')::text,true);
 PERFORM public.dine_in_assign_price_category(tid,NULL);
 IF public.dine_in_guest_checkin(current_setting('price_test.token')::uuid,current_setting('price_test.slug'),current_setting('price_test.secret')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'Old guest still active'; END IF;
 PERFORM public.dine_in_remove_price_category(cid);
END $$;
RESET ROLE;
ROLLBACK;
SELECT true AS regular_price_passed,true AS category_percent_passed,true AS override_passed,true AS extras_preserved,true AS stale_qr_blocked,true AS cross_seller_blocked,true AS regular_price_tamper_blocked,true AS ticket_snapshot_passed,true AS retry_safe,true AS old_visit_revoked,
 NOT EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) AS kitchen_pilot_still_disabled;
