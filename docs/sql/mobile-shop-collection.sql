-- Phase 6D: one-account, one-order test of native Pay on Collection.
-- Apply in Lovable SQL editor after mobile-payment-pilot.sql. No new orders are created.
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='create_shop_collection_order'
      AND pg_get_function_identity_arguments(p.oid) LIKE '%_customer_id uuid%_request_key uuid%_items jsonb%_delivery jsonb%_expected_total numeric%')
  THEN RAISE EXCEPTION 'Existing transactional shop collection function missing'; END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.mobile_collection_config(
 id integer PRIMARY KEY CHECK(id=1),
 enabled boolean NOT NULL DEFAULT false,
 pilot_user_id uuid REFERENCES auth.users(id),
 pilot_max_total numeric(12,2) NOT NULL DEFAULT 20 CHECK(pilot_max_total>0 AND pilot_max_total<=100),
 pilot_started_at timestamptz,
 pilot_expires_at timestamptz
);
INSERT INTO public.mobile_collection_config(id) VALUES(1) ON CONFLICT DO NOTHING;
UPDATE public.mobile_collection_config SET enabled=false,pilot_user_id=NULL,pilot_started_at=NULL,pilot_expires_at=NULL WHERE id=1;
CREATE TABLE IF NOT EXISTS public.mobile_collection_receipts(
 user_id uuid NOT NULL REFERENCES auth.users(id),
 request_key uuid NOT NULL,
 order_id uuid UNIQUE NOT NULL REFERENCES public.orders(id),
 order_number text NOT NULL,
 amount numeric(12,2) NOT NULL CHECK(amount>0 AND amount<=100),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 acknowledged_at timestamptz,
 PRIMARY KEY(user_id,request_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS mobile_collection_one_unacknowledged
 ON public.mobile_collection_receipts(user_id) WHERE acknowledged_at IS NULL;
ALTER TABLE public.mobile_collection_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_collection_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mobile_collection_config,public.mobile_collection_receipts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.mobile_collection_config,public.mobile_collection_receipts TO service_role;

CREATE OR REPLACE FUNCTION public.mobile_place_shop_collection(
 _customer_id uuid,_request_key uuid,_items jsonb,_delivery jsonb,_expected_total numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c public.mobile_collection_config%ROWTYPE;
 r public.mobile_collection_receipts%ROWTYPE;
 result jsonb;
 o public.orders%ROWTYPE;
BEGIN
 IF _customer_id IS NULL OR _request_key IS NULL THEN RAISE EXCEPTION 'Invalid request'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(_customer_id::text,621727));
 SELECT * INTO r FROM public.mobile_collection_receipts
   WHERE user_id=_customer_id AND (request_key=_request_key OR acknowledged_at IS NULL)
   ORDER BY (request_key=_request_key) DESC LIMIT 1;
 IF FOUND THEN RETURN jsonb_build_object('order_id',r.order_id,'order_number',r.order_number,'amount',r.amount,'already_created',true); END IF;
 SELECT * INTO c FROM public.mobile_collection_config WHERE id=1 FOR SHARE;
 IF NOT FOUND OR c.enabled IS DISTINCT FROM true OR c.pilot_user_id IS DISTINCT FROM _customer_id
  OR c.pilot_started_at IS NULL OR c.pilot_expires_at IS NULL
  OR c.pilot_started_at>clock_timestamp() OR c.pilot_expires_at<=clock_timestamp()
  OR c.pilot_expires_at-c.pilot_started_at>interval '2 hours'
  OR _expected_total IS NULL OR _expected_total<=0 OR _expected_total>c.pilot_max_total
  OR _expected_total<>round(_expected_total,2)
  OR _delivery->>'delivery_type' IS DISTINCT FROM 'pickup'
 THEN RAISE EXCEPTION 'Collection test unavailable'; END IF;
 -- Never run the two native pilots concurrently. Historical cancelled online
 -- orders are not changed or resolved here, and no provider call is made.
 PERFORM 1 FROM public.mobile_payment_config WHERE id=1 AND enabled=false FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Online payment pilot must be disabled'; END IF;
 IF EXISTS(SELECT 1 FROM public.mobile_collection_receipts WHERE user_id=_customer_id AND created_at>=c.pilot_started_at)
  OR EXISTS(SELECT 1 FROM public.mobile_payment_attempts WHERE user_id=_customer_id AND acknowledged_at IS NULL)
  OR EXISTS(SELECT 1 FROM public.orders WHERE user_id=_customer_id AND status='pending_payment')
 THEN RAISE EXCEPTION 'Check existing orders before trying again'; END IF;
 -- Existing RPC owns stock, repricing, eligibility and transactional writes.
 SELECT public.create_shop_collection_order(_customer_id=>_customer_id,_request_key=>_request_key,
   _items=>_items,_delivery=>_delivery,_expected_total=>_expected_total) INTO result;
 IF result->>'success' IS DISTINCT FROM 'true' OR result->>'already_created' IS DISTINCT FROM 'false'
  OR result->>'order_id' IS NULL OR result->>'order_number' IS NULL THEN RAISE EXCEPTION 'Collection not confirmed'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=(result->>'order_id')::uuid AND user_id=_customer_id;
 IF NOT FOUND OR o.payment_method IS DISTINCT FROM 'cod' OR o.delivery_type IS DISTINCT FROM 'pickup'
   OR o.payment_reference IS NOT NULL OR o.total IS DISTINCT FROM _expected_total
   OR o.order_number IS DISTINCT FROM result->>'order_number'
 THEN RAISE EXCEPTION 'Collection order mismatch'; END IF;
 INSERT INTO public.mobile_collection_receipts(user_id,request_key,order_id,order_number,amount)
 VALUES (_customer_id,_request_key,o.id,o.order_number,o.total);
 RETURN jsonb_build_object('order_id',o.id,'order_number',o.order_number,'amount',o.total,'already_created',false);
END $$;
CREATE OR REPLACE FUNCTION public.mobile_acknowledge_shop_collection(_customer_id uuid,_order_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE public.mobile_collection_receipts SET acknowledged_at=coalesce(acknowledged_at,clock_timestamp())
 WHERE user_id=_customer_id AND order_id=_order_id;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.mobile_place_shop_collection(uuid,uuid,jsonb,jsonb,numeric),public.mobile_acknowledge_shop_collection(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mobile_place_shop_collection(uuid,uuid,jsonb,jsonb,numeric),public.mobile_acknowledge_shop_collection(uuid,uuid) TO service_role;
COMMIT;
-- All flags must be true. No activation yet.
SELECT
 (SELECT NOT enabled FROM public.mobile_collection_config WHERE id=1) AS collection_disabled,
 (SELECT NOT enabled FROM public.mobile_payment_config WHERE id=1) AS momo_disabled,
 (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.mobile_collection_config'::regclass,'public.mobile_collection_receipts'::regclass)) AS rls_enabled,
 NOT has_table_privilege('authenticated','public.mobile_collection_receipts','SELECT') AND NOT has_table_privilege('anon','public.mobile_collection_receipts','SELECT') AS receipts_private,
 NOT has_table_privilege('service_role','public.mobile_collection_config','UPDATE') AND NOT has_table_privilege('service_role','public.mobile_collection_receipts','INSERT') AS direct_writes_blocked,
 NOT has_function_privilege('authenticated','public.mobile_place_shop_collection(uuid,uuid,jsonb,jsonb,numeric)','EXECUTE') AND NOT has_function_privilege('anon','public.mobile_place_shop_collection(uuid,uuid,jsonb,jsonb,numeric)','EXECUTE') AS customers_blocked,
 has_function_privilege('service_role','public.mobile_place_shop_collection(uuid,uuid,jsonb,jsonb,numeric)','EXECUTE') AS trusted_service_enabled;
-- Kill switch: UPDATE public.mobile_collection_config SET enabled=false WHERE id=1;
