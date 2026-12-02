import { useQuery } from "@tanstack/react-query";
import { useCatalogueRealtime } from "./catalogue-realtime";
import { supabase } from "@/integrations/supabase/client";

export type Banner = {
  id: string;
  title: string | null;
  subtitle: string | null;
  image_url: string;
  link_url: string | null;
  cta_label: string | null;
  is_active: boolean;
  sort_order: number;
};

export const BANNERS_KEY = ["banners"] as const;

async function fetchBanners(activeOnly: boolean): Promise<Banner[]> {
  let q = supabase
    .from("banners")
    .select("id,title,subtitle,image_url,link_url,cta_label,is_active,sort_order")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });
  if (activeOnly) q = q.eq("is_active", true);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Banner[];
}

export function useBanners(activeOnly = true) {
  useCatalogueRealtime("banners");

  return useQuery({
    queryKey: [...BANNERS_KEY, activeOnly],
    staleTime: 2 * 60_000,
    queryFn: () => fetchBanners(activeOnly),
  });
}
