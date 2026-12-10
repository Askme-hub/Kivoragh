-- Authorize ONE test account; does not activate any checkout or payment.
-- Replace the zero UUID below with the independent test buyer's Auth user ID.
-- No passwords, OTPs, or secrets are required.
BEGIN;
DO $setup$
DECLARE v_buyer uuid:='00000000-0000-0000-0000-000000000000'; v_cap numeric:=100.00;
BEGIN
 IF v_buyer='00000000-0000-0000-0000-000000000000'::uuid THEN RAISE EXCEPTION 'Replace the placeholder with the test buyer Auth user ID'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND pilot_only AND NOT enabled AND NOT order_bridge_enabled AND NOT payment_connection_enabled FOR UPDATE) THEN RAISE EXCEPTION 'Pilot must remain disabled during account setup'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=v_buyer) OR NOT EXISTS(SELECT 1 FROM public.addresses WHERE user_id=v_buyer) THEN RAISE EXCEPTION 'Use an existing test buyer with a saved address'; END IF;
 IF public.is_approved_seller(v_buyer) OR EXISTS(SELECT 1 FROM public.pickup_station_members WHERE user_id=v_buyer AND status='active') THEN RAISE EXCEPTION 'Use an independent buyer account, not an approved seller or active station member'; END IF;
 IF EXISTS(SELECT 1 FROM public.pickup_instant_pilot_customers WHERE customer_id<>v_buyer AND expires_at>now()) THEN RAISE EXCEPTION 'Another pilot account is already active'; END IF;
 INSERT INTO public.pickup_instant_pilot_customers(customer_id,maximum_total,expires_at)
 VALUES(v_buyer,v_cap,clock_timestamp()+interval '2 hours')
 ON CONFLICT(customer_id) DO UPDATE SET maximum_total=excluded.maximum_total,expires_at=excluded.expires_at;
END;
$setup$;
COMMIT;
SELECT count(*) AS active_pilot_accounts,max(maximum_total) AS maximum_total_ghs,max(expires_at) AS access_expires_at
FROM public.pickup_instant_pilot_customers WHERE expires_at>now();
