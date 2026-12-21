-- Restaurant-only staff. Apply after dine-in-prepaid.sql. No POS grants or automatic activation.
BEGIN;
ALTER TABLE public.dine_in_live_config ADD COLUMN IF NOT EXISTS staff_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS public.dining_team(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 seller_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 employee uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 nickname text NOT NULL CHECK(char_length(nickname) BETWEEN 2 AND 60),
 duty text NOT NULL CHECK(duty IN ('waiter','kitchen','cashier')),
 accepted boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(seller_id,employee), CHECK(seller_id<>employee)
);
CREATE INDEX IF NOT EXISTS dining_team_employee ON public.dining_team(employee);
CREATE TABLE IF NOT EXISTS public.dining_team_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),seller_id uuid NOT NULL,actor uuid NOT NULL,
 membership uuid NOT NULL,employee uuid NOT NULL,duty text NOT NULL,operation text NOT NULL,
 target uuid,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.dining_team ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dining_team_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dining_team,public.dining_team_events FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.dining_team_limit(_shop uuid)
RETURNS int LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce((SELECT p.staff_limit FROM public.restaurant_plan_assignments a
 JOIN public.restaurant_subscription_plans p ON p.id=a.plan_id
 JOIN public.seller_profiles s ON s.user_id=a.seller_id
 JOIN public.food_seller_settings f ON f.seller_id=s.user_id
 WHERE a.seller_id=_shop AND NOT a.revoked AND a.expires_at>now() AND a.features->>'kitchen'='true'
 AND a.features->>'guest_ordering'='true' AND s.status='approved' AND f.is_food_seller),0);
$$;

CREATE OR REPLACE FUNCTION public.dining_team_open(_shop uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=_shop AND direct_enabled AND staff_enabled)
 AND public.dine_in_live_enabled(_shop) AND public.dining_team_limit(_shop)>=(SELECT count(*) FROM public.dining_team WHERE seller_id=_shop)
 AND public.dining_team_limit(_shop)>0;
$$;

CREATE OR REPLACE FUNCTION public.dining_team_list(_owner boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('capacity',CASE WHEN _owner THEN public.dining_team_limit(auth.uid()) END,
 'open',CASE WHEN _owner THEN public.dining_team_open(auth.uid()) END,
 'members',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'name',m.nickname,'shop',s.shop_name,
 'employee',m.employee,'duty',m.duty,'accepted',m.accepted,'open',public.dining_team_open(m.seller_id)) ORDER BY m.created_at)
 FROM public.dining_team m LEFT JOIN public.seller_profiles s ON s.user_id=m.seller_id
 WHERE CASE WHEN _owner THEN m.seller_id=auth.uid() ELSE m.employee=auth.uid() END),'[]'::jsonb));
$$;

CREATE OR REPLACE FUNCTION public.dining_team_manage(_op text,_id uuid,_name text,_duty text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who uuid:=auth.uid(); m public.dining_team%ROWTYPE;
BEGIN
 IF who IS NULL OR _id IS NULL THEN RAISE EXCEPTION 'Account unavailable'; END IF;
 IF _op='invite' THEN
  PERFORM 1 FROM public.restaurant_plan_assignments WHERE seller_id=who FOR UPDATE;
  IF NOT FOUND OR (SELECT count(*) FROM public.dining_team WHERE seller_id=who)>=public.dining_team_limit(who)
    OR who=_id OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=_id) THEN RAISE EXCEPTION 'Check account and restaurant seats'; END IF;
  INSERT INTO public.dining_team(seller_id,employee,nickname,duty) VALUES(who,_id,btrim(_name),_duty) RETURNING * INTO m;
 ELSE
  SELECT * INTO m FROM public.dining_team WHERE id=_id AND (seller_id=who OR employee=who) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Membership unavailable'; END IF;
  IF _op='accept' AND m.employee=who AND NOT m.accepted AND public.dining_team_limit(m.seller_id)>0 THEN
   UPDATE public.dining_team SET accepted=true WHERE id=m.id;
  ELSIF (_op='remove' AND m.seller_id=who) OR (_op='leave' AND m.employee=who) THEN
   DELETE FROM public.dining_team WHERE id=m.id;
  ELSE RAISE EXCEPTION 'Membership action unavailable'; END IF;
 END IF;
 INSERT INTO public.dining_team_events(seller_id,actor,membership,employee,duty,operation)
 VALUES(m.seller_id,who,m.id,m.employee,m.duty,_op);
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.dining_team_queue(_member uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE m public.dining_team%ROWTYPE; result jsonb;
BEGIN
 SELECT * INTO m FROM public.dining_team WHERE id=_member AND employee=auth.uid() AND accepted;
 IF NOT FOUND OR NOT public.dining_team_open(m.seller_id) THEN RAISE EXCEPTION 'Staff access unavailable'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'table',r.table_label,'area',r.dining_category,
 'state',coalesce(o.state,'pending'),'paid',paid.ok,'name',CASE WHEN m.duty<>'kitchen' AND r.created_at>=now()-interval '24 hours' THEN r.customer_name END,
 'phone',CASE WHEN m.duty='waiter' AND r.created_at>=now()-interval '24 hours' THEN r.phone END,
 'total',CASE WHEN m.duty<>'kitchen' THEN r.total END,
 'items',(SELECT jsonb_agg(jsonb_build_object('name',x->>'name','qty',x->'qty','extras',
 (SELECT jsonb_agg(opt->>'choice_name') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(x->'options')='array' THEN x->'options' ELSE '[]'::jsonb END) AS opts(opt))))
 FROM jsonb_array_elements(r.items) AS lines(x))) ORDER BY r.created_at),'[]'::jsonb) INTO result
 FROM public.dine_in_direct_requests r
 LEFT JOIN public.dine_in_live_orders o ON o.id=r.live_order_id AND o.seller_id=r.seller_id AND o.visit_id=r.visit_id
 CROSS JOIN LATERAL (SELECT EXISTS(SELECT 1 FROM public.dine_in_prepay p WHERE p.request_id=r.id AND p.state='paid') AS ok) paid
 WHERE r.seller_id=m.seller_id AND (
 (m.duty='waiter' AND r.state='pending' AND r.created_at>=now()-interval '10 minutes')
 OR (r.state='accepted' AND (
 (m.duty='waiter' AND o.state='ready') OR (m.duty='kitchen' AND o.state IN ('accepted','preparing'))
 OR (m.duty='cashier' AND o.state='served' AND NOT EXISTS(SELECT 1 FROM public.dine_in_prepay p WHERE p.request_id=r.id)
 AND NOT EXISTS(SELECT 1 FROM public.dine_in_live_bills b WHERE b.visit_id=o.visit_id AND b.state<>'requested')
 AND NOT EXISTS(SELECT 1 FROM public.dine_in_momo_intents i WHERE i.visit_id=o.visit_id AND i.state<>'failed')))));
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.dining_team_action(_member uuid,_id uuid,_op text,_amount numeric)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE m public.dining_team%ROWTYPE; r public.dine_in_direct_requests%ROWTYPE; o public.dine_in_live_orders%ROWTYPE;
 b public.dine_in_live_bills%ROWTYPE; session_row public.dine_in_checkins%ROWTYPE; t record; shop_slug text;
 internal_secret uuid:=gen_random_uuid(); code text:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
 oid uuid; visit uuid; confirmed numeric; confirmed_items jsonb;
BEGIN
 SELECT * INTO m FROM public.dining_team WHERE id=_member AND employee=auth.uid() AND accepted FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Staff access unavailable'; END IF;
 PERFORM 1 FROM public.dine_in_settings WHERE seller_id=m.seller_id FOR UPDATE;
 SELECT * INTO r FROM public.dine_in_direct_requests WHERE id=_id AND seller_id=m.seller_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
 PERFORM 1 FROM public.dine_in_tables WHERE id=r.table_id AND seller_id=m.seller_id FOR UPDATE;
 PERFORM 1 FROM public.dine_in_live_config WHERE seller_id=m.seller_id FOR UPDATE;
 IF NOT public.dining_team_open(m.seller_id) THEN RAISE EXCEPTION 'Staff access unavailable'; END IF;
 SELECT * INTO STRICT r FROM public.dine_in_direct_requests WHERE id=_id AND seller_id=m.seller_id FOR UPDATE;
 IF r.state='pending' AND m.duty='waiter' AND _op IN ('accept','decline') THEN
  IF _op='decline' THEN
   UPDATE public.dine_in_direct_requests SET state='declined',customer_name=NULL,phone=NULL WHERE id=_id;
  ELSE
    IF r.created_at<now()-interval '10 minutes' THEN RAISE EXCEPTION 'Request expired'; END IF;
    SELECT s.slug INTO shop_slug FROM public.seller_profiles s WHERE s.user_id=r.seller_id;
    SELECT * INTO t FROM public.dine_in_direct_table(r.qr_token,shop_slug);
    IF NOT FOUND OR t.table_id<>r.table_id OR t.seller_id<>r.seller_id THEN RAISE EXCEPTION 'Table unavailable'; END IF;
    PERFORM 1 FROM public.dine_in_live_config WHERE seller_id=r.seller_id AND direct_enabled FOR UPDATE;
    IF NOT FOUND OR NOT public.dine_in_live_enabled(r.seller_id) THEN RAISE EXCEPTION 'Restaurant ordering unavailable'; END IF;
    -- Release only a completed prior direct visit, never an unrelated guest session.
    DELETE FROM public.dine_in_checkins c USING public.dine_in_direct_requests d
    WHERE c.table_id=r.table_id AND c.visit_id=d.visit_id AND d.table_id=r.table_id AND
    (EXISTS(SELECT 1 FROM public.dine_in_live_bills x WHERE x.visit_id=d.visit_id AND x.state IN ('cash_received','momo_received'))
    OR EXISTS(SELECT 1 FROM public.dine_in_live_orders x WHERE x.id=d.live_order_id AND x.state='cancelled'));
    SELECT * INTO session_row FROM public.dine_in_checkins WHERE table_id=r.table_id;
    IF session_row.guest_hash IS NOT NULL AND session_row.session_expires>now() AND session_row.qr_token=r.qr_token THEN RAISE EXCEPTION 'End current session first'; END IF;
    INSERT INTO public.dine_in_checkins(table_id,qr_token,invite_hash,invite_expires)
    VALUES(r.table_id,r.qr_token,sha256(convert_to(code,'UTF8')),now()+interval '10 minutes')
    ON CONFLICT(table_id) DO UPDATE SET qr_token=excluded.qr_token,invite_hash=excluded.invite_hash,
    invite_expires=excluded.invite_expires,attempts=0,guest_hash=NULL,session_expires=NULL;
   
    IF NOT public.dine_in_join_checkin(r.qr_token,shop_slug,code,internal_secret) THEN RAISE EXCEPTION 'Table unavailable'; END IF;
    oid:=public.dine_in_submit_live_order(r.qr_token,shop_slug,internal_secret,r.id,r.requested_items);
    SELECT x.visit_id,x.total,x.items INTO visit,confirmed,confirmed_items FROM public.dine_in_live_orders x WHERE x.id=oid AND x.seller_id=r.seller_id;
    IF NOT FOUND OR confirmed IS DISTINCT FROM r.total OR confirmed_items IS DISTINCT FROM r.items THEN RAISE EXCEPTION 'Meal total changed'; END IF;
    UPDATE public.dine_in_live_orders SET state='accepted' WHERE id=oid AND seller_id=m.seller_id AND state='received';
    IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
    INSERT INTO public.dine_in_live_events(order_id,state,actor) VALUES(oid,'accepted',auth.uid());
    UPDATE public.dine_in_direct_requests SET state='accepted',live_order_id=oid,visit_id=visit WHERE id=_id;
    -- Reject competing requests from the same table once a real order is accepted.
    UPDATE public.dine_in_direct_requests SET state='declined',customer_name=NULL,phone=NULL WHERE table_id=r.table_id AND id<>_id AND state='pending';
  END IF;
 ELSIF r.state='accepted' THEN
  SELECT * INTO STRICT o FROM public.dine_in_live_orders WHERE id=r.live_order_id AND seller_id=m.seller_id AND visit_id=r.visit_id FOR UPDATE;
  IF (m.duty='kitchen' AND ((o.state='accepted' AND _op='preparing') OR (o.state='preparing' AND _op='ready')))
   OR (m.duty='waiter' AND o.state='ready' AND _op='served') THEN
   IF _op='served' THEN DELETE FROM public.dine_in_live_reservations WHERE order_id=o.id; END IF;
   UPDATE public.dine_in_live_orders SET state=_op WHERE id=o.id;
   INSERT INTO public.dine_in_live_events(order_id,state,actor) VALUES(o.id,_op,auth.uid());
  ELSIF m.duty='cashier' AND _op='cash' AND o.state='served' AND _amount=r.total AND _amount=o.total THEN
   IF EXISTS(SELECT 1 FROM public.dine_in_prepay p WHERE p.request_id=r.id)
    OR EXISTS(SELECT 1 FROM public.dine_in_live_orders x WHERE x.visit_id=o.visit_id AND x.id<>o.id)
   THEN RAISE EXCEPTION 'Cash unavailable'; END IF;
   INSERT INTO public.dine_in_live_bills(visit_id,seller_id,table_id,table_label,amount,order_ids)
   VALUES(o.visit_id,o.seller_id,o.table_id,o.table_label,o.total,ARRAY[o.id]) ON CONFLICT(visit_id) DO NOTHING;
   SELECT * INTO STRICT b FROM public.dine_in_live_bills WHERE visit_id=o.visit_id AND seller_id=m.seller_id FOR UPDATE;
   IF b.state<>'requested' OR b.amount IS DISTINCT FROM _amount OR b.order_ids IS DISTINCT FROM ARRAY[o.id]
    OR EXISTS(SELECT 1 FROM public.dine_in_momo_intents i WHERE i.visit_id=b.visit_id AND i.state<>'failed')
   THEN RAISE EXCEPTION 'Cash unavailable'; END IF;
   UPDATE public.dine_in_live_bills SET state='cash_received',received_at=clock_timestamp(),received_by=auth.uid() WHERE visit_id=b.visit_id;
   DELETE FROM public.dine_in_checkins WHERE table_id=r.table_id AND visit_id=r.visit_id;
   UPDATE public.dine_in_direct_requests SET customer_name=NULL,phone=NULL WHERE id=r.id;
  ELSE RAISE EXCEPTION 'Action unavailable'; END IF;
 ELSE RAISE EXCEPTION 'Action unavailable'; END IF;
 INSERT INTO public.dining_team_events(seller_id,actor,membership,employee,duty,operation,target)
 VALUES(m.seller_id,auth.uid(),m.id,m.employee,m.duty,_op,_id);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.dining_team_limit(uuid),public.dining_team_open(uuid),public.dining_team_list(boolean),public.dining_team_manage(text,uuid,text,text),public.dining_team_queue(uuid),public.dining_team_action(uuid,uuid,text,numeric) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dining_team_list(boolean),public.dining_team_manage(text,uuid,text,text),public.dining_team_queue(uuid),public.dining_team_action(uuid,uuid,text,numeric) TO authenticated;
COMMIT;
SELECT (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.dining_team'::regclass,'public.dining_team_events'::regclass)) AS rls_enabled,
 NOT has_table_privilege('authenticated','public.dining_team','INSERT,UPDATE,DELETE,SELECT') AS private_memberships,
 NOT has_table_privilege('authenticated','public.dining_team_events','SELECT,INSERT') AS private_audit,
 NOT has_function_privilege('anon','public.dining_team_action(uuid,uuid,text,numeric)','EXECUTE') AS guest_blocked,
 NOT has_function_privilege('authenticated','public.dining_team_open(uuid)','EXECUTE') AS helper_private,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE staff_enabled OR ordering_enabled OR momo_enabled OR sms_enabled OR prepaid_enabled) AS pilots_disabled,
 NOT EXISTS(SELECT 1 FROM public.dining_team) AS no_auto_grants;
