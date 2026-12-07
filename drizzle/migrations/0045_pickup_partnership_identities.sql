-- Phase 3: limited business labels for existing pickup partnerships.
-- No access to private account details; no checkout or payment changes.
BEGIN;
CREATE FUNCTION public.pickup_partnership_identities(_partnership_ids uuid[])
RETURNS TABLE(partnership_id uuid,station_name text,station_code text,seller_shop_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _partnership_ids IS NULL OR cardinality(_partnership_ids)>50 THEN
    RAISE EXCEPTION 'Supply up to 50 partnership identifiers';
  END IF;
  -- Exactly the existing partnership read policy. This permits historical labels
  -- for the seller and active owner/manager memberships, but not unrelated users
  -- or collection agents. The join returns only business identity.
  RETURN QUERY
    SELECT p.id,s.business_name::text,s.station_code::text,sp.shop_name::text
    FROM public.seller_pickup_partnerships p
    JOIN public.pickup_stations s ON s.id=p.station_id
    LEFT JOIN public.seller_profiles sp ON sp.user_id=p.seller_id
    WHERE p.id=ANY(_partnership_ids)
      AND (p.seller_id=auth.uid() OR public.is_pickup_member(p.station_id,ARRAY['owner','manager']) OR public.has_role(auth.uid(),'admin'))
    ORDER BY p.id;
END $$;
REVOKE EXECUTE ON FUNCTION public.pickup_partnership_identities(uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pickup_partnership_identities(uuid[]) TO authenticated;
COMMENT ON FUNCTION public.pickup_partnership_identities(uuid[]) IS
  'Current business labels for existing authorized partnerships. No private contact, payment or user profile details.';
COMMIT;
