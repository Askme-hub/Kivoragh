-- Safe production preflight: read only. No activation.
SELECT check_name,result FROM (
 SELECT 'Instant checkout disabled' AS check_name,NOT enabled AS result FROM public.pickup_instant_policy WHERE id=true
 UNION ALL SELECT 'Order bridge disabled',NOT order_bridge_enabled FROM public.pickup_instant_policy WHERE id=true
 UNION ALL SELECT 'Payment connection disabled',NOT payment_connection_enabled FROM public.pickup_instant_policy WHERE id=true
 UNION ALL SELECT 'Trusted bridge installed',has_function_privilege('service_role','public.pickup_server_prepare_instant_group(uuid,uuid,uuid,jsonb,text,text,numeric)','EXECUTE')
 UNION ALL SELECT 'Customer bridge blocked',NOT has_function_privilege('authenticated','public.pickup_server_prepare_instant_group(uuid,uuid,uuid,jsonb,text,text,numeric)','EXECUTE') AND NOT has_function_privilege('anon','public.pickup_server_prepare_instant_group(uuid,uuid,uuid,jsonb,text,text,numeric)','EXECUTE')
 UNION ALL SELECT 'Single seller guard installed',position('Single seller requires an instant quotation' IN pg_get_functiondef('public.create_grouped_pickup_checkout(uuid,uuid,jsonb,text,text,numeric)'::regprocedure))>0
 UNION ALL SELECT 'OTP expiry check installed',position('v_session->>''otp_available''' IN pg_get_functiondef('public.pickup_instant_payment_ui(uuid)'::regprocedure))>0
 UNION ALL SELECT 'Carrier evidence trigger installed',EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.pickup_transport_quotes'::regclass AND tgname='pickup_guard_instant_quote_origin' AND tgenabled<>'D')
 UNION ALL SELECT 'Master reservation customer execution blocked',NOT has_function_privilege('authenticated','public.begin_checkout_group_provider_payment(uuid,uuid,text,text)','EXECUTE') AND NOT has_function_privilege('anon','public.begin_checkout_group_provider_payment(uuid,uuid,text,text)','EXECUTE')
 UNION ALL SELECT 'Receipt recording customer execution blocked',NOT has_function_privilege('authenticated','public.record_verified_checkout_group_payment(text,text,numeric,text)','EXECUTE') AND NOT has_function_privilege('anon','public.record_verified_checkout_group_payment(text,text,numeric,text)','EXECUTE')
 UNION ALL SELECT 'Finalizer customer execution blocked',NOT has_function_privilege('authenticated','public.finalize_verified_checkout_group(uuid)','EXECUTE') AND NOT has_function_privilege('anon','public.finalize_verified_checkout_group(uuid)','EXECUTE')
) checks ORDER BY check_name;
