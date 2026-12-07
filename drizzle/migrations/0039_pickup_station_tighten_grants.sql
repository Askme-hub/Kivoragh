DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['pickup_stations','pickup_station_members','pickup_station_admin_log','seller_pickup_partnerships','pickup_settings'] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
  END LOOP;
END $$;
REVOKE ALL ON SEQUENCE public.pickup_station_code_seq FROM PUBLIC, anon, authenticated;
REVOKE UPDATE, DELETE, TRUNCATE ON public.pickup_station_admin_log FROM service_role;