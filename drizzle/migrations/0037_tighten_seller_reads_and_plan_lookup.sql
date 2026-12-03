DROP POLICY IF EXISTS "orders seller read" ON public.orders;
CREATE POLICY "orders seller read" ON public.orders FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'seller'::public.app_role) AND public.is_order_seller(id, auth.uid()));

DROP POLICY IF EXISTS "order_items seller read own" ON public.order_items;
CREATE POLICY "order_items seller read own" ON public.order_items FOR SELECT TO authenticated
  USING (seller_id = auth.uid() AND public.has_role(auth.uid(), 'seller'::public.app_role));

CREATE OR REPLACE FUNCTION public.active_seller_plan(_user_id uuid)
 RETURNS subscription_plan
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when _user_id = auth.uid()
      or pg_trigger_depth() > 0
      or coalesce(auth.role(), '') = 'service_role'
      or public.has_role(auth.uid(), 'admin'::public.app_role)
    then coalesce(
      (select plan from public.seller_subscriptions
        where user_id = _user_id and status = 'active'
          and (expires_at is null or expires_at > now())
        order by plan desc
        limit 1), 'free'::public.subscription_plan)
    else 'free'::public.subscription_plan
  end
$function$;
REVOKE EXECUTE ON FUNCTION public.active_seller_plan(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.active_seller_plan(uuid) TO authenticated, service_role;

ALTER TABLE public.push_subscriptions ADD CONSTRAINT push_subscriptions_endpoint_host
  CHECK (endpoint ~ '^https://([a-z0-9-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)(/|$)') NOT VALID;