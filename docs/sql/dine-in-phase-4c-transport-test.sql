-- Restaurant collection transport rollback test. No external provider calls.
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
-- Functions remain inaccessible before and after this transaction.
GRANT EXECUTE ON FUNCTION public.dine_in_submit_live_order(uuid,text,uuid,uuid,jsonb),public.dine_in_live_request_cash_bill(uuid,text,uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dine_in_live_owner_advance(uuid,text),public.dine_in_live_owner_cash_received(uuid,numeric) TO authenticated;
SET LOCAL ROLE anon;
DO $$
DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF NOT public.dine_in_join_checkin(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'),current_setting('kitchen_test.code'),current_setting('kitchen_test.secret')::uuid) THEN RAISE EXCEPTION 'Check-in failed'; END IF;
 BEGIN PERFORM public.dine_in_submit_live_order(current_setting('kitchen_test.token')::uuid,current_setting('kitchen_test.slug'),current_setting('kitchen_test.secret')::uuid,current_setting('kitchen_test.request')::uuid,current_setting('kitchen_test.items')::jsonb);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Live restaurant ordering disabled' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Disabled live ordering accepted'; END IF;
END $$;
RESET ROLE;
INSERT INTO public.restaurant_plan_assignments(seller_id,plan_id,plan_name,table_limit,features,expires_at)
 VALUES(current_setting('kitchen_test.owner')::uuid,'professional','Rollback test',200,'{"guest_ordering":true,"kitchen":true,"custom_pricing":true,"momo":true}',now()+interval '1 day');
INSERT INTO public.dine_in_live_config(seller_id,ordering_enabled,cash_enabled) VALUES(current_setting('kitchen_test.owner')::uuid,true,true)
ON CONFLICT(seller_id) DO UPDATE SET ordering_enabled=true,cash_enabled=true;
SET LOCAL ROLE anon;
DO $$
DECLARE tok uuid:=current_setting('kitchen_test.token')::uuid; DECLARE sl text:=current_setting('kitchen_test.slug'); DECLARE sec uuid:=current_setting('kitchen_test.secret')::uuid; DECLARE req uuid:=current_setting('kitchen_test.request')::uuid;
DECLARE items jsonb:=current_setting('kitchen_test.items')::jsonb; DECLARE id uuid; DECLARE denied boolean:=false;
BEGIN
 IF public.dine_in_live_guest_status(tok,sl,current_setting('kitchen_test.other_secret')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'Guest isolation failed'; END IF;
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
SET LOCAL ROLE anon;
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
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
DECLARE tok uuid:=current_setting('kitchen_test.token')::uuid; DECLARE sl text:=current_setting('kitchen_test.slug'); DECLARE sec uuid:=current_setting('kitchen_test.secret')::uuid; DECLARE r jsonb; DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 r:=public.dine_in_live_request_cash_bill(tok,sl,sec);
 IF r->>'state' IS DISTINCT FROM 'requested' OR (r->>'amount')::numeric IS DISTINCT FROM (current_setting('kitchen_test.items')::jsonb->0->>'unit_price')::numeric THEN RAISE EXCEPTION 'Cash bill amount wrong'; END IF;
 IF public.dine_in_live_request_cash_bill(tok,sl,sec) IS DISTINCT FROM r THEN RAISE EXCEPTION 'Bill retry failed'; END IF;
 BEGIN PERFORM public.dine_in_submit_live_order(tok,sl,sec,gen_random_uuid(),current_setting('kitchen_test.items')::jsonb); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Dining bill already locked' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'New order accepted after bill'; END IF;
 PERFORM set_config('live_test.visit',r->>'visit_id',true);
 PERFORM set_config('live_test.amount',r->>'amount',true);
END $$;
RESET ROLE;
UPDATE public.dine_in_live_config SET momo_enabled=true,momo_fee_percent=1,momo_fee_fixed=0.25 WHERE seller_id=current_setting('kitchen_test.owner')::uuid;
SET LOCAL ROLE service_role;
DO $$
DECLARE tok uuid:=current_setting('kitchen_test.token')::uuid; DECLARE sl text:=current_setting('kitchen_test.slug'); DECLARE sec uuid:=current_setting('kitchen_test.secret')::uuid;
DECLARE amount_due numeric:=current_setting('live_test.amount')::numeric; DECLARE fee numeric; DECLARE r jsonb; DECLARE ref text; DECLARE denied boolean:=false;
BEGIN
 fee:=round(amount_due/100+0.25,2);
 BEGIN PERFORM public.dine_in_momo_start_transport(tok,sl,sec,0,amount_due,repeat('a',64),'MTN'); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Review payment amount' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Fee tampering accepted'; END IF;
 r:=public.dine_in_momo_start_transport(tok,sl,sec,fee,amount_due+fee,repeat('a',64),'MTN');
 ref:=r->>'reference';
 IF r->>'send' IS DISTINCT FROM 'true' OR r->>'stage' IS DISTINCT FROM 'initial_claimed' THEN RAISE EXCEPTION 'Initial claim failed'; END IF;
 IF public.dine_in_momo_start_transport(tok,sl,sec,fee,amount_due+fee,repeat('a',64),'MTN')->>'send' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Duplicate send'; END IF;
 denied:=false;
 BEGIN PERFORM public.dine_in_momo_start_transport(tok,sl,sec,fee,amount_due+fee,repeat('b',64),'MTN'); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Previous payer already selected' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Payer switch accepted'; END IF;
 IF public.dine_in_momo_transport_status(tok,sl,current_setting('kitchen_test.other_secret')::uuid,false) IS NOT NULL THEN RAISE EXCEPTION 'Guest transport isolation failed'; END IF;
 IF public.dine_in_momo_transport_transition(ref,'initial_claimed','continuation_claimed') THEN RAISE EXCEPTION 'Invalid continuation'; END IF;
 IF NOT public.dine_in_momo_transport_transition(ref,'initial_claimed','otp_ready') THEN RAISE EXCEPTION 'OTP readiness failed'; END IF;
 denied:=false;
 BEGIN PERFORM public.dine_in_momo_claim_otp(tok,sl,sec,repeat('a',64),'AT'); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Verification unavailable; check payment status' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'OTP channel switch accepted'; END IF;
 r:=public.dine_in_momo_claim_otp(tok,sl,sec,repeat('a',64),'MTN');
 IF r->>'reference' IS DISTINCT FROM ref THEN RAISE EXCEPTION 'OTP claim failed'; END IF;
 denied:=false;
 BEGIN PERFORM public.dine_in_momo_claim_otp(tok,sl,sec,repeat('a',64),'MTN'); EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Verification unavailable; check payment status' THEN RAISE; END IF; denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'OTP retry accepted'; END IF;
 IF NOT public.dine_in_momo_transport_transition(ref,'otp_claimed','continuation_claimed') OR public.dine_in_momo_transport_transition(ref,'otp_claimed','continuation_claimed') THEN RAISE EXCEPTION 'Continuation claim not single-use'; END IF;
 IF NOT public.dine_in_momo_transport_transition(ref,'continuation_claimed','review') THEN RAISE EXCEPTION 'Ambiguous response not held'; END IF;
 IF public.dine_in_momo_transport_status(tok,sl,sec,true)->>'poll_allowed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'First poll blocked'; END IF;
 IF public.dine_in_momo_transport_status(tok,sl,sec,true)->>'poll_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Poll throttle failed'; END IF;
 IF public.dine_in_momo_transport_status(tok,sl,sec,false)->>'state' IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'Ambiguous payment marked final'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT true AS fee_tamper_blocked,true AS initial_claim_once,true AS payer_bound,true AS guest_isolated,true AS otp_once,true AS otp_channel_bound,true AS continuation_once,true AS invalid_transition_blocked,true AS ambiguity_unresolved,true AS poll_throttled,
 NOT EXISTS(SELECT 1 FROM public.dine_in_momo_transport) AS no_transport_persisted,
 NOT EXISTS(SELECT 1 FROM public.dine_in_momo_intents) AS no_intents_persisted,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled OR momo_enabled) AS live_still_disabled;
