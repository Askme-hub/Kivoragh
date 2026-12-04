-- Review existing realtime.messages policies before applying.
-- Only conversation participants can access this new private topic namespace.
BEGIN;
CREATE OR REPLACE FUNCTION public.can_use_kivora_chat_presence(p_topic text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT EXISTS (
  SELECT 1 FROM public.conversations c
  WHERE p_topic='kivora-private-chat:'||c.id::text
    AND (c.customer_id=(SELECT auth.uid()) OR c.seller_id=(SELECT auth.uid()))
    AND NOT EXISTS (
     SELECT 1 FROM public.chat_blocks b
     WHERE (b.blocker_id=c.customer_id AND b.blocked_id=c.seller_id)
        OR (b.blocker_id=c.seller_id AND b.blocked_id=c.customer_id)
    )
 );
$$;
REVOKE ALL ON FUNCTION public.can_use_kivora_chat_presence(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.can_use_kivora_chat_presence(text) TO authenticated;
DROP POLICY IF EXISTS kivora_chat_presence_read ON realtime.messages;
DROP POLICY IF EXISTS kivora_chat_presence_write ON realtime.messages;
DROP POLICY IF EXISTS kivora_chat_presence_guard_read ON realtime.messages;
DROP POLICY IF EXISTS kivora_chat_presence_guard_write ON realtime.messages;
CREATE POLICY kivora_chat_presence_read ON realtime.messages FOR SELECT TO authenticated
 USING (extension IN ('broadcast','presence') AND public.can_use_kivora_chat_presence((SELECT realtime.topic())));
CREATE POLICY kivora_chat_presence_write ON realtime.messages FOR INSERT TO authenticated
 WITH CHECK (extension IN ('broadcast','presence') AND public.can_use_kivora_chat_presence((SELECT realtime.topic())));
-- Restrictive policies prevent other permissive policies from widening this namespace.
-- They leave all other Realtime topics unaffected.
CREATE POLICY kivora_chat_presence_guard_read ON realtime.messages AS RESTRICTIVE FOR SELECT TO authenticated
 USING (coalesce((SELECT realtime.topic()),'') NOT LIKE 'kivora-private-chat:%' OR
 (extension IN ('broadcast','presence') AND public.can_use_kivora_chat_presence((SELECT realtime.topic()))));
CREATE POLICY kivora_chat_presence_guard_write ON realtime.messages AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK (coalesce((SELECT realtime.topic()),'') NOT LIKE 'kivora-private-chat:%' OR
 (extension IN ('broadcast','presence') AND public.can_use_kivora_chat_presence((SELECT realtime.topic()))));
-- Unauthenticated private-channel clients must not be allowed by broader existing policies.
DROP POLICY IF EXISTS kivora_chat_presence_anon_read ON realtime.messages;
DROP POLICY IF EXISTS kivora_chat_presence_anon_write ON realtime.messages;
CREATE POLICY kivora_chat_presence_anon_read ON realtime.messages AS RESTRICTIVE FOR SELECT TO anon
 USING (coalesce((SELECT realtime.topic()),'') NOT LIKE 'kivora-private-chat:%');
CREATE POLICY kivora_chat_presence_anon_write ON realtime.messages AS RESTRICTIVE FOR INSERT TO anon
 WITH CHECK (coalesce((SELECT realtime.topic()),'') NOT LIKE 'kivora-private-chat:%');
COMMIT;
