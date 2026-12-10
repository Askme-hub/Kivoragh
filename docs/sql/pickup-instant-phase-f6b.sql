-- F6B: one-seller instant pickup uses the existing master payment ledger.
-- All release flags stay off. Manual grouped checkout still requires two sellers.
BEGIN;
DO $guard$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND NOT enabled AND NOT order_bridge_enabled AND NOT payment_connection_enabled) THEN RAISE EXCEPTION 'Keep instant checkout disabled'; END IF;
END $guard$;
DO $patch$
DECLARE v_def text; v_new text;
BEGIN
 -- Patch only the known cardinality checks; preserve every other live guard and grant.
 v_def:=pg_get_functiondef('public.create_grouped_pickup_checkout(uuid,uuid,jsonb,text,text,numeric)'::regprocedure);
 IF position('Single seller requires an instant quotation' IN v_def)=0 THEN
  v_new:=regexp_replace(v_def,'IF[[:space:]]+v_count[[:space:]]+NOT[[:space:]]+BETWEEN[[:space:]]+2[[:space:]]+AND[[:space:]]+30[[:space:]]+THEN',
   $replacement$IF v_count = 1 AND NOT EXISTS(
     SELECT 1 FROM public.pickup_transport_quotes q
     JOIN public.pickup_instant_quotes i ON i.id=q.instant_quote_id AND i.customer_id=q.customer_id AND i.seller_id=q.seller_id AND i.station_id=q.station_id
     WHERE q.id=(_quotes->0->>'quote_id')::uuid AND q.customer_id=_customer_id
     AND q.status='quoted' AND i.expires_at>clock_timestamp()
     AND EXISTS(SELECT 1 FROM public.pickup_instant_policy WHERE id=true AND enabled AND order_bridge_enabled AND payment_connection_enabled)
   ) THEN RAISE EXCEPTION 'Single seller requires an instant quotation'; END IF;
   IF v_count NOT BETWEEN 1 AND 30 THEN$replacement$);
  IF v_new=v_def THEN RAISE EXCEPTION 'Existing grouped cardinality guard differs; review live definition'; END IF;
  EXECUTE v_new;
 END IF;
 v_def:=pg_get_functiondef('public.pickup_review_grouped_instant_quotes(uuid,jsonb)'::regprocedure);
 IF position('Select 1 to 10 shops' IN v_def)=0 THEN
  v_new:=replace(v_def,'jsonb_array_length(_shops) NOT BETWEEN 2 AND 10','jsonb_array_length(_shops) NOT BETWEEN 1 AND 10');
  IF v_new=v_def THEN RAISE EXCEPTION 'Instant review cardinality guard differs'; END IF;
  v_new:=replace(v_new,'Select 2 to 10 shops','Select 1 to 10 shops');
  EXECUTE v_new;
 END IF;
 v_def:=pg_get_functiondef('public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)'::regprocedure);
 IF position('jsonb_array_length(_shops) NOT BETWEEN 1 AND 10' IN v_def)=0 THEN
  v_new:=replace(v_def,'jsonb_array_length(_shops) NOT BETWEEN 2 AND 10','jsonb_array_length(_shops) NOT BETWEEN 1 AND 10');
  IF v_new=v_def THEN RAISE EXCEPTION 'Instant order bridge cardinality guard differs'; END IF;
  EXECUTE v_new;
 END IF;
END;
$patch$;
REVOKE ALL ON FUNCTION public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.create_grouped_pickup_checkout(uuid,uuid,jsonb,text,text,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_grouped_pickup_checkout(uuid,uuid,jsonb,text,text,numeric) TO service_role;
COMMIT;
SELECT enabled AS instant_checkout_enabled,order_bridge_enabled,payment_connection_enabled,
 position('Single seller requires an instant quotation' IN pg_get_functiondef('public.create_grouped_pickup_checkout(uuid,uuid,jsonb,text,text,numeric)'::regprocedure))>0 AS single_instant_order_guard_installed,
 position('Select 1 to 10 shops' IN pg_get_functiondef('public.pickup_review_grouped_instant_quotes(uuid,jsonb)'::regprocedure))>0 AS single_review_installed,
 position('jsonb_array_length(_shops) NOT BETWEEN 1 AND 10' IN pg_get_functiondef('public.pickup_prepare_instant_group(uuid,uuid,jsonb,text,text,numeric)'::regprocedure))>0 AS single_bridge_installed,
 NOT has_function_privilege('authenticated','public.create_grouped_pickup_checkout(uuid,uuid,jsonb,text,text,numeric)','EXECUTE') AS direct_engine_blocked
FROM public.pickup_instant_policy WHERE id=true;
