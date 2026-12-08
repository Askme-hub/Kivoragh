-- Phase 2C: private text conversations between approved sellers and pickup stations.
-- Apply in one transaction. Customer messaging, payments and checkout are unchanged.

CREATE TABLE public.pickup_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id uuid NOT NULL REFERENCES public.pickup_stations(id) ON DELETE RESTRICT,
  seller_id uuid NOT NULL,
  station_name text NOT NULL,
  station_code text NOT NULL,
  seller_shop_name text NOT NULL,
  closed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_message_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (station_id,seller_id)
);
CREATE INDEX pickup_conversations_seller_recent ON public.pickup_conversations(seller_id,last_message_at DESC);
CREATE INDEX pickup_conversations_station_recent ON public.pickup_conversations(station_id,last_message_at DESC);

CREATE TABLE public.pickup_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.pickup_conversations(id) ON DELETE RESTRICT,
  sender_id uuid NOT NULL,
  sender_side text NOT NULL CHECK (sender_side IN ('seller','station')),
  client_message_id uuid NOT NULL,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (conversation_id,sender_id,client_message_id)
);
CREATE INDEX pickup_messages_thread_recent ON public.pickup_messages(conversation_id,created_at DESC,id DESC);
CREATE INDEX pickup_messages_sender_rate ON public.pickup_messages(sender_id,created_at DESC);

ALTER TABLE public.pickup_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_conversations,public.pickup_messages FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.pickup_conversations,public.pickup_messages TO authenticated,service_role;

-- No general administrator access to private business conversations.
CREATE FUNCTION public.pickup_conversation_can_read(_conversation_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.pickup_conversations c
    JOIN public.pickup_stations s ON s.id=c.station_id AND s.status='approved'
    WHERE c.id=_conversation_id AND auth.uid() IS NOT NULL
      AND public.is_approved_seller(c.seller_id)
      AND (auth.uid()=c.seller_id OR
        public.is_pickup_operator(c.station_id,ARRAY['owner','manager']))
  );
$$;
REVOKE EXECUTE ON FUNCTION public.pickup_conversation_can_read(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pickup_conversation_can_read(uuid) TO authenticated;
CREATE POLICY "pickup conversation participants" ON public.pickup_conversations
  FOR SELECT TO authenticated USING (public.pickup_conversation_can_read(id));
CREATE POLICY "pickup message participants" ON public.pickup_messages
  FOR SELECT TO authenticated USING (public.pickup_conversation_can_read(conversation_id));

-- Only an approved seller can initiate a new thread with a currently advertised station.
-- Existing threads remain accessible while both parties remain operational.
CREATE FUNCTION public.pickup_open_conversation(_station_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_s public.pickup_stations%ROWTYPE; v_listing public.pickup_station_listing_versions%ROWTYPE;
  v_shop text; v_id uuid; v_suspensions bigint; v_max numeric;
  v_user uuid:=auth.uid();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO v_s FROM public.pickup_stations WHERE id=_station_id AND status='approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Station is not available'; END IF;
  SELECT shop_name INTO v_shop FROM public.seller_profiles WHERE user_id=v_user AND status='approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Approved seller required'; END IF;
  IF v_s.owner_user_id=v_user OR public.is_pickup_member(_station_id) THEN
    RAISE EXCEPTION 'Cannot contact your own station as a seller';
  END IF;
  SELECT id INTO v_id FROM public.pickup_conversations WHERE station_id=_station_id AND seller_id=v_user;
  IF FOUND THEN RETURN v_id; END IF;
  SELECT * INTO v_listing FROM public.pickup_station_listing_versions WHERE station_id=_station_id ORDER BY version_number DESC LIMIT 1;
  SELECT count(*) INTO v_suspensions FROM public.pickup_station_admin_log WHERE station_id=_station_id AND action='suspend';
  SELECT marketplace_max_fee INTO v_max FROM public.pickup_settings WHERE id=true FOR SHARE;
  IF NOT FOUND OR v_listing.id IS NULL OR NOT v_listing.accepting_partnerships
    OR v_listing.suspension_count<>v_suspensions
    OR greatest(v_listing.small_parcel_fee,v_listing.medium_parcel_fee,v_listing.large_parcel_fee,v_listing.cod_extra_fee,v_listing.return_fee)>v_max
  THEN RAISE EXCEPTION 'Station listing is unavailable'; END IF;
  IF (SELECT count(*) FROM public.pickup_conversations WHERE seller_id=v_user AND created_at>=clock_timestamp()-interval '24 hours')>=10 THEN
    RAISE EXCEPTION 'Daily new conversation limit reached';
  END IF;
  INSERT INTO public.pickup_conversations(station_id,seller_id,station_name,station_code,seller_shop_name)
  VALUES(_station_id,v_user,v_s.business_name,v_s.station_code,v_shop) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION public.pickup_send_message(_conversation_id uuid,_client_message_id uuid,_body text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_c public.pickup_conversations%ROWTYPE; v_station uuid; v_seller uuid;
  v_side text; v_id uuid; v_existing text; v_text text:=btrim(_body);
  v_user uuid:=auth.uid();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _client_message_id IS NULL OR v_text IS NULL OR char_length(v_text) NOT BETWEEN 1 AND 2000
  THEN RAISE EXCEPTION 'Message must contain 1 to 2000 characters and a request ID'; END IF;
  SELECT station_id,seller_id INTO v_station,v_seller FROM public.pickup_conversations WHERE id=_conversation_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversation unavailable'; END IF;
  -- Lock in station -> seller -> thread order. Same order as opening a thread.
  PERFORM 1 FROM public.pickup_stations WHERE id=v_station AND status='approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversation unavailable'; END IF;
  PERFORM 1 FROM public.seller_profiles WHERE user_id=v_seller AND status='approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversation unavailable'; END IF;
  SELECT * INTO v_c FROM public.pickup_conversations WHERE id=_conversation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversation unavailable'; END IF;
  IF v_user=v_seller THEN v_side:='seller';
  ELSIF public.is_pickup_operator(v_station,ARRAY['owner','manager']) THEN v_side:='station';
  ELSE RAISE EXCEPTION 'Conversation unavailable'; END IF;
  SELECT id,body INTO v_id,v_existing FROM public.pickup_messages
    WHERE conversation_id=_conversation_id AND sender_id=v_user AND client_message_id=_client_message_id;
  IF FOUND THEN
    IF v_existing IS DISTINCT FROM v_text THEN RAISE EXCEPTION 'Message request ID already used'; END IF;
    RETURN v_id;
  END IF;
  IF v_c.closed THEN RAISE EXCEPTION 'Conversation is closed'; END IF;
  -- The station lock serializes sends within a station; seller lock serializes sends by that seller.
  IF (SELECT count(*) FROM public.pickup_messages WHERE conversation_id=_conversation_id AND sender_side=v_side
       AND created_at>=clock_timestamp()-interval '1 minute')>=20 THEN
    RAISE EXCEPTION 'Message rate limit reached';
  END IF;
  INSERT INTO public.pickup_messages(conversation_id,sender_id,sender_side,client_message_id,body)
    VALUES(_conversation_id,v_user,v_side,_client_message_id,v_text) RETURNING id INTO v_id;
  UPDATE public.pickup_conversations SET last_message_at=clock_timestamp() WHERE id=_conversation_id;
  RETURN v_id;
END $$;

-- Station operators may stop or resume messages in a thread.
-- Sellers cannot override a station closure.
CREATE FUNCTION public.pickup_set_conversation_closed(_conversation_id uuid,_closed boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_station uuid; v_seller uuid;
BEGIN
  IF auth.uid() IS NULL OR _closed IS NULL THEN RAISE EXCEPTION 'Invalid request'; END IF;
  SELECT station_id,seller_id INTO v_station,v_seller FROM public.pickup_conversations WHERE id=_conversation_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversation unavailable'; END IF;
  PERFORM 1 FROM public.pickup_stations WHERE id=v_station AND status='approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversation unavailable'; END IF;
  PERFORM 1 FROM public.seller_profiles WHERE user_id=v_seller AND status='approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversation unavailable'; END IF;
  IF NOT (auth.uid()<>v_seller AND public.is_pickup_operator(v_station,ARRAY['owner','manager'])) THEN
    RAISE EXCEPTION 'Station owner or manager required';
  END IF;
  UPDATE public.pickup_conversations SET closed=_closed WHERE id=_conversation_id;
END $$;

REVOKE EXECUTE ON FUNCTION public.pickup_open_conversation(uuid),
  public.pickup_send_message(uuid,uuid,text),
  public.pickup_set_conversation_closed(uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pickup_open_conversation(uuid),
  public.pickup_send_message(uuid,uuid,text),
  public.pickup_set_conversation_closed(uuid,boolean) TO authenticated;
