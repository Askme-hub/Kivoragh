-- Phase F5B: owner-scoped payment UI projection. No feature activation.
BEGIN;
CREATE OR REPLACE FUNCTION public.pickup_instant_payment_ui(_group_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_user uuid:=auth.uid(); v_enabled boolean; v_group uuid; v_total numeric;
 v_master jsonb; v_session jsonb; v_reserved boolean; v_order uuid; v_stage text; v_status text; v_attempts integer;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT enabled AND order_bridge_enabled AND payment_connection_enabled INTO v_enabled FROM public.pickup_instant_policy WHERE id=true;
 v_enabled:=coalesce(v_enabled,false) AND EXISTS(SELECT 1 FROM public.checkout_group_settings WHERE id=true AND grouped_checkout_enabled AND grouped_prepaid_enabled)
 AND EXISTS(SELECT 1 FROM public.pickup_settings WHERE id=true AND partner_checkout_enabled AND partner_payment_enabled AND quote_requests_enabled AND parcel_operations_enabled AND collection_verification_enabled AND verification_method='otp');
 IF _group_id IS NULL THEN
  SELECT r.group_id INTO v_group FROM public.pickup_instant_group_requests r
  JOIN public.checkout_groups g ON g.id=r.group_id AND g.customer_id=v_user
  WHERE r.customer_id=v_user AND EXISTS(SELECT 1 FROM public.checkout_group_orders c JOIN public.orders o ON o.id=c.order_id WHERE c.group_id=r.group_id AND o.status='pending_payment' AND o.payment_status='pending')
  ORDER BY g.id LIMIT 1;
 ELSE
  SELECT r.group_id INTO v_group FROM public.pickup_instant_group_requests r JOIN public.checkout_groups g ON g.id=r.group_id AND g.customer_id=v_user WHERE r.group_id=_group_id AND r.customer_id=v_user;
 END IF;
 IF v_group IS NULL THEN RETURN jsonb_build_object('enabled',v_enabled,'found',false); END IF;
 SELECT order_total INTO v_total FROM public.checkout_group_financials WHERE group_id=v_group AND payment_method='online';
 SELECT c.order_id INTO v_order FROM public.checkout_group_orders c JOIN public.orders o ON o.id=c.order_id AND o.user_id=v_user WHERE c.group_id=v_group ORDER BY c.order_id LIMIT 1;
 IF v_total IS NULL OR v_order IS NULL THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
 v_master:=public.my_checkout_group_payment(v_group);
 v_status:=coalesce(v_master->>'payment_status','unknown');
 SELECT EXISTS(SELECT 1 FROM public.checkout_group_payment_requests WHERE group_id=v_group) INTO v_reserved;
 IF v_reserved THEN
  v_session:=public.my_checkout_group_provider_session(v_group);
  v_stage:=coalesce(v_session->>'stage','unknown');
  IF coalesce(v_session->>'otp_attempts_remaining','') ~ '^[0-9]$' THEN v_attempts:=(v_session->>'otp_attempts_remaining')::integer; END IF;
 ELSE v_stage:='not_reserved'; END IF;
 RETURN jsonb_build_object('enabled',v_enabled,'found',true,'group_id',v_group,'first_order_id',v_order,'total',v_total,'payment_status',v_status,'reserved',v_reserved,'stage',v_stage,
 'start_allowed',v_enabled AND NOT v_reserved AND v_status='awaiting_payment',
 'otp_allowed',v_enabled AND v_reserved AND v_status='payment_pending' AND v_stage='otp_required' AND coalesce(v_attempts,0)>0,
 'otp_attempts_remaining',coalesce(v_attempts,0));
END;
$f$;
REVOKE ALL ON FUNCTION public.pickup_instant_payment_ui(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_instant_payment_ui(uuid) TO authenticated;
COMMIT;
SELECT jsonb_build_object('instant_checkout_enabled',enabled,'order_bridge_enabled',order_bridge_enabled,'payment_connection_enabled',payment_connection_enabled,
 'owner_scoped_ui_installed',has_function_privilege('authenticated','public.pickup_instant_payment_ui(uuid)','EXECUTE'),
 'anonymous_ui_blocked',NOT has_function_privilege('anon','public.pickup_instant_payment_ui(uuid)','EXECUTE'),
 'provider_session_contract',pg_get_functiondef('public.my_checkout_group_provider_session(uuid)'::regprocedure),
 'master_status_contract',pg_get_functiondef('public.my_checkout_group_payment(uuid)'::regprocedure)) AS verification_result
FROM public.pickup_instant_policy WHERE id=true;
