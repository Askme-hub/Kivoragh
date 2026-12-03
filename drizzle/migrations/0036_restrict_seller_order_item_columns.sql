REVOKE UPDATE ON public.order_items FROM authenticated, anon;
GRANT UPDATE (fulfillment_status, rider_name, rider_phone, tracking_note) ON public.order_items TO authenticated;