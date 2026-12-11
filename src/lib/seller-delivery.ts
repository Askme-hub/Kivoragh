import type { RegionalDelivery } from "./regional-delivery";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type SellerDelivery = {
  user_id: string;
  regional_rates: RegionalDelivery[];
  shop_name: string;
  door_delivery_fee: number;
  pickup_enabled: boolean;
  pickup_station: string | null;
  pickup_region: string | null;
  pickup_fee: number;
  pickup_latitude:number|null;
  pickup_longitude:number|null;
  store_region: string | null;
  deliver_all_regions: boolean;
};

/** Fetch delivery settings for the given seller ids (approved shops, public-readable). */
export function useSellerDelivery(sellerIds: string[]) {
  const ids = Array.from(new Set(sellerIds.filter(Boolean))).sort();
  return useQuery({
    queryKey: ["seller-delivery", ids.join(",")],
    enabled: ids.length > 0,
    queryFn: async (): Promise<SellerDelivery[]> => {
      const { data, error } = await supabase
        .from("seller_profiles")
        .select("user_id, shop_name, door_delivery_fee, pickup_enabled, pickup_station, pickup_region, pickup_fee, pickup_latitude, pickup_longitude, store_region, deliver_all_regions")
        .in("user_id", ids);
      if (error) throw error;
      const rates = await (supabase as any).from("seller_regional_delivery").select("seller_id,region,delivery_enabled,delivery_fee,delivery_days,cod_enabled").in("seller_id",ids);
      if(rates.error)throw rates.error;
      const rows=(rates.data??[]) as RegionalDelivery[];
      return (data ?? []).map((d: any) => ({
        user_id: d.user_id,
        regional_rates: rows.filter(r=>r.seller_id===d.user_id).map(r=>({...r,delivery_fee:Number(r.delivery_fee)})),
        shop_name: d.shop_name,
        door_delivery_fee: Number(d.door_delivery_fee ?? 0),
        pickup_enabled: Boolean(d.pickup_enabled),
        pickup_station: d.pickup_station ?? null,
        pickup_region: d.pickup_region ?? null,
        pickup_fee: Number(d.pickup_fee ?? 10),
        pickup_latitude:d.pickup_latitude??null,
        pickup_longitude:d.pickup_longitude??null,
        store_region: d.store_region ?? null,
        deliver_all_regions: Boolean(d.deliver_all_regions),
      }));
    },
  });
}
