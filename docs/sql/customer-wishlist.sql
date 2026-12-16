-- Phase 5B2: install once in the existing Kivora database before enabling sync.
-- Additive only; does not import, delete or change existing customer data.
BEGIN;

CREATE TABLE IF NOT EXISTS public.customer_wishlist_items (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);

CREATE INDEX IF NOT EXISTS customer_wishlist_items_user_created_idx
  ON public.customer_wishlist_items (user_id, created_at DESC, product_id);

ALTER TABLE public.customer_wishlist_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_wishlist_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.customer_wishlist_items TO authenticated;

DROP POLICY IF EXISTS customer_wishlist_select_own ON public.customer_wishlist_items;
CREATE POLICY customer_wishlist_select_own ON public.customer_wishlist_items
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS customer_wishlist_insert_own ON public.customer_wishlist_items;
CREATE POLICY customer_wishlist_insert_own ON public.customer_wishlist_items
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = customer_wishlist_items.product_id
        AND p.approval_status = 'approved'
    )
  );

DROP POLICY IF EXISTS customer_wishlist_delete_own ON public.customer_wishlist_items;
CREATE POLICY customer_wishlist_delete_own ON public.customer_wishlist_items
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Fail the transaction if unexpected policies could broaden access.
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'customer_wishlist_items') <> 3
  THEN
    RAISE EXCEPTION 'Unexpected wishlist policies; inspect before enabling sync';
  END IF;
END $$;

COMMIT;

-- Return structure and privileges only, never customer data.
SELECT
  (SELECT relrowsecurity FROM pg_class
   WHERE oid = 'public.customer_wishlist_items'::regclass) AS rls_enabled,
  (SELECT count(*) = 3 FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'customer_wishlist_items') AS three_policies,
  NOT (
    has_table_privilege('anon', 'public.customer_wishlist_items', 'SELECT')
    OR has_table_privilege('anon', 'public.customer_wishlist_items', 'INSERT')
    OR has_table_privilege('anon', 'public.customer_wishlist_items', 'DELETE')
  ) AS anonymous_blocked,
  has_table_privilege('authenticated', 'public.customer_wishlist_items', 'SELECT')
    AND has_table_privilege('authenticated', 'public.customer_wishlist_items', 'INSERT')
    AND has_table_privilege('authenticated', 'public.customer_wishlist_items', 'DELETE')
    AS signed_in_operations,
  NOT has_table_privilege('authenticated', 'public.customer_wishlist_items', 'UPDATE') AS update_blocked,
  to_regprocedure('public.mobile_verify_phone(uuid,text,uuid,text)') IS NOT NULL AS phone_verification_rpc_available;
