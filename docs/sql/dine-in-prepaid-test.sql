-- Prepaid dining rollback test. No provider calls or persistent orders.
BEGIN;
DO $$
DECLARE p record; DECLARE second_user uuid; DECLARE choice_ids uuid[]; DECLARE q jsonb; DECLARE items jsonb;
BEGIN
 IF EXISTS(SELECT 1 FROM public.dine_in_kitchen_pilot WHERE enabled) OR EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled OR momo_enabled) OR EXISTS(SELECT 1 FROM public.dine_in_live_orders) OR EXISTS(SELECT 1 FROM public.dine_in_direct_requests) OR EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE prepaid_enabled OR direct_enabled OR sms_enabled) THEN RAISE EXCEPTION 'Disable existing pilot before rollback test'; END IF;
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
 VALUES(current_setting('kitchen_test.owner')::uuid,'professional','Rollback test',200,'{"guest_ordering":true,"kitchen":true,"custom_pricing":true,"momo":true}',now()+interval '1 day',false)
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
INSERT INTO public.dine_in_live_config(seller_id,ordering_enabled,cash_enabled,direct_enabled,momo_enabled,momo_fee_percent,momo_fee_fixed,prepaid_enabled)
 VALUES(current_setting('kitchen_test.owner')::uuid,true,true,true,true,2,0.10,false)
 ON CONFLICT(seller_id) DO UPDATE SET ordering_enabled=true,cash_enabled=true,direct_enabled=true,momo_enabled=true,momo_fee_percent=2,momo_fee_fixed=0.10,prepaid_enabled=false;
DO $$ BEGIN
 IF public.dining_prepaid_quote(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'),100) IS NOT NULL THEN RAISE EXCEPTION 'Disabled quote exposed'; END IF;
 UPDATE public.dine_in_live_config SET prepaid_enabled=true WHERE seller_id=current_setting('kitchen_test.owner')::uuid;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE tok uuid:=current_setting('kitchen_test.token')::uuid; sl text:=current_setting('kitchen_test.slug');
 sec uuid:=current_setting('kitchen_test.secret')::uuid; req uuid:=current_setting('kitchen_test.request')::uuid;
 items jsonb:=current_setting('kitchen_test.items')::jsonb; menu numeric:=(items->0->>'unit_price')::numeric;
 fee numeric:=round(menu*0.02+0.10,2); due numeric:=menu+fee; ref text; q jsonb; denied boolean:=false;
 digest text:=repeat('a',64); first_ref text; first_id uuid:=gen_random_uuid();
BEGIN
 q:=public.dining_prepaid_quote(tok,sl,menu);
 IF (q->>'total')::numeric IS DISTINCT FROM due OR (q->>'fee')::numeric IS DISTINCT FROM fee THEN RAISE EXCEPTION 'Fee mismatch'; END IF;
 BEGIN PERFORM public.dining_prepaid_start(tok,sl,req,sec,'Test diner','233200000001',items,fee+1,due,digest,'MTN');
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Review total' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Tampered fee accepted'; END IF;
 first_ref:=public.dining_prepaid_start(tok,sl,first_id,sec,'Test diner','233200000001',items,fee,due,digest,'MTN')->>'reference';
 IF public.dining_prepaid_verify(first_ref,first_ref,due,'GHS',true,2,'test-failed-1') IS DISTINCT FROM 'failed' THEN RAISE EXCEPTION 'Failure not recorded'; END IF;
 PERFORM set_config('prepaid.first_ref',first_ref,true);
 q:=public.dining_prepaid_start(tok,sl,req,sec,'Test diner','233200000001',items,fee,due,digest,'MTN');
 ref:=q->>'reference';
 IF q->>'send' IS DISTINCT FROM 'true' OR ref IS NULL OR public.dining_prepaid_start(tok,sl,req,sec,'Test diner','233200000001',items,fee,due,digest,'MTN')->>'send' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Claim repeated'; END IF;
 IF public.dining_prepaid_status(req,gen_random_uuid()) IS NOT NULL OR public.dining_prepaid_poll(req,gen_random_uuid()) IS NOT NULL THEN RAISE EXCEPTION 'Guest access leaked'; END IF;
 IF public.dining_prepaid_poll(req,sec) IS DISTINCT FROM ref OR public.dining_prepaid_poll(req,sec) IS NOT NULL THEN RAISE EXCEPTION 'Poll throttle failed'; END IF;
 IF NOT public.dining_prepaid_step(ref,'initial_claimed','otp_ready') THEN RAISE EXCEPTION 'OTP not ready'; END IF;
 IF public.dining_prepaid_otp(req,sec,digest,'AT') IS NOT NULL OR public.dining_prepaid_otp(req,sec,repeat('b',64),'MTN') IS NOT NULL THEN RAISE EXCEPTION 'Wrong payer or network accepted'; END IF;
 IF public.dining_prepaid_otp(req,sec,digest,'MTN')->>'reference' IS DISTINCT FROM ref THEN RAISE EXCEPTION 'OTP claim failed'; END IF;
 IF public.dining_prepaid_otp(req,sec,digest,'MTN') IS NOT NULL THEN RAISE EXCEPTION 'OTP repeated'; END IF;
 IF NOT public.dining_prepaid_step(ref,'otp_claimed','continuation_claimed') THEN RAISE EXCEPTION 'Continuation failed'; END IF;
 IF NOT public.dining_prepaid_step(ref,'continuation_claimed','prompt') THEN RAISE EXCEPTION 'Prompt failed'; END IF;
 IF public.dining_prepaid_verify(ref,ref,due+1,'GHS',true,1,'test-paid-1') IS DISTINCT FROM 'unresolved'
 OR public.dining_prepaid_verify(ref,ref,due,'GHS',false,1,'test-paid-1') IS DISTINCT FROM 'unresolved'
 OR public.dining_prepaid_verify(ref,first_ref,due,'GHS',true,1,'test-paid-1') IS DISTINCT FROM 'unresolved'
 OR public.dining_prepaid_verify(ref,ref,due,'GHS',true,0,'test-paid-1') IS DISTINCT FROM 'unresolved' THEN RAISE EXCEPTION 'Mismatch accepted'; END IF;
 denied:=false;
 BEGIN PERFORM public.dine_in_direct_submit(tok,sl,gen_random_uuid(),sec,'Cash attempt','233200000002',items);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Payment awaiting confirmation' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Cash overlap allowed'; END IF;
 PERFORM set_config('prepaid.ref',ref,true); PERFORM set_config('prepaid.due',due::text,true);
END $$;
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.dine_in_live_orders) OR (SELECT stock FROM public.products WHERE id=current_setting('kitchen_test.product')::uuid) IS DISTINCT FROM current_setting('kitchen_test.stock')::int THEN RAISE EXCEPTION 'Premature order or stock change'; END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE ref text:=current_setting('prepaid.ref'); due numeric:=current_setting('prepaid.due')::numeric; first_ref text:=current_setting('prepaid.first_ref'); st jsonb;
BEGIN
 IF public.dining_prepaid_verify(ref,ref,due,'GHS',true,1,'test-paid-1') IS DISTINCT FROM 'paid' THEN RAISE EXCEPTION 'Paid order unavailable'; END IF;
 IF public.dining_prepaid_verify(ref,ref,due,'GHS',true,1,'test-paid-1') IS DISTINCT FROM 'already_paid' THEN RAISE EXCEPTION 'Duplicate verification failed'; END IF;
 st:=public.dining_prepaid_status(current_setting('kitchen_test.request')::uuid,current_setting('kitchen_test.secret')::uuid);
 IF st->>'state' IS DISTINCT FROM 'preparing' OR st->>'verified' IS DISTINCT FROM 'true' OR (st->>'amount')::numeric IS DISTINCT FROM due THEN RAISE EXCEPTION 'Receipt failed'; END IF;
 IF public.dining_prepaid_verify(first_ref,first_ref,due,'GHS',true,1,'test-late-1') IS DISTINCT FROM 'review' THEN RAISE EXCEPTION 'Late payment incorrectly fulfilled'; END IF;
END $$;
RESET ROLE;
DO $$
DECLARE o public.dine_in_live_orders%ROWTYPE;
BEGIN
 SELECT * INTO STRICT o FROM public.dine_in_live_orders;
 IF o.state<>'preparing' OR (SELECT stock FROM public.products WHERE id=current_setting('kitchen_test.product')::uuid) IS DISTINCT FROM current_setting('kitchen_test.stock')::int-1 THEN RAISE EXCEPTION 'Stock or kitchen incorrect'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=o.visit_id AND b.state='momo_received' AND b.amount=o.total) THEN RAISE EXCEPTION 'Net bill incorrect'; END IF;
 PERFORM set_config('prepaid.order_id',o.id::text,true);
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE oid uuid:=current_setting('prepaid.order_id')::uuid; denied boolean:=false; st jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('kitchen_test.owner'),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kitchen_test.owner'),'role','authenticated')::text,true);
 st:=public.dine_in_direct_owner_state();
 IF st->'contacts'->0->>'prepaid' IS DISTINCT FROM 'true' OR jsonb_array_length(st->'requests')<>0 OR jsonb_array_length(st->'payments')<>1 THEN RAISE EXCEPTION 'Owner payment display incorrect'; END IF;
 PERFORM public.dine_in_live_owner_advance(oid,'ready');
 PERFORM public.dine_in_live_owner_advance(oid,'served');
 BEGIN PERFORM public.dine_in_direct_owner_cash(oid,(current_setting('kitchen_test.items')::jsonb->0->>'unit_price')::numeric);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Bill already settled' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Duplicate cash accepted'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT true AS fee_checked,true AS claim_once,true AS otp_bound,true AS poll_throttled,true AS mismatch_blocked,true AS cash_guarded,true AS kitchen_after_payment,true AS stock_once,true AS receipt_verified,true AS late_review,
 NOT EXISTS(SELECT 1 FROM public.dine_in_prepay) AS no_collections,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_orders) AS no_orders,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE prepaid_enabled OR momo_enabled OR ordering_enabled OR direct_enabled) AS pilots_disabled;
