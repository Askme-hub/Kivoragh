import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PRICED_PRODUCT_FIELDS, toPricedProduct } from "./products";
import { PRICE_REFRESH_MS } from "./pricing";

export type PublicStore = {
  user_id: string;
  slug: string;
  shop_name: string;
  bio: string | null;
  logo_url: string | null;
  banner_url: string | null;
  location: string | null;
  whatsapp_number: string | null;
  business_category: string | null;
  status: string;
  created_at: string;
  product_count: number;
  verification_status: string;
};

export type SellerBadge = {
  shop_name: string;
  slug: string | null;
  logo_url: string | null;
  verified: boolean;
};

/** Public lookup of a seller's shop name/link and Kivora Verified state (approved shops only). */
export function useSellerBadge(sellerId: string | null | undefined) {
  return useQuery({
    queryKey: ["seller-badge", sellerId],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("public_seller_badge", {
        _seller_id: sellerId!,
      });
      if (error) throw error;
      return ((data as SellerBadge[] | null) ?? [])[0] ?? null;
    },
    enabled: !!sellerId,
  });
}

export function usePublicStore(slug: string) {
  return useQuery({
    queryKey: ["public-store", slug],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("public_store", { _slug: slug });
      if (error) throw error;
      const row = (data as PublicStore[] | null)?.[0] ?? null;
      return row;
    },
    enabled: !!slug,
  });
}

export function useStoreProducts(sellerId: string | undefined) {
  return useQuery({
    queryKey: ["store-products", sellerId,"available"],
    refetchInterval: PRICE_REFRESH_MS,
    queryFn: async ({signal}) => {
      // Store filters must include products beyond the Data API's row cap.
      const size=500;
      const items: Array<ReturnType<typeof toPricedProduct> & {subcategoryId?:string}>=[];
      for(let offset=0;;offset+=size){
        const {data,error}=await supabase.from("storefront_product_prices")
          .select(`${PRICED_PRODUCT_FIELDS},subcategory_id`)
          .not("price","is",null).eq("seller_id",sellerId!)
          .eq("approval_status","approved").gt("stock",0)
          .order("created_at",{ascending:false}).order("id",{ascending:true})
          .range(offset,offset+size-1).abortSignal(signal);
        if(error)throw error;
        const rows=data??[];
        items.push(...rows.map(row=>({...toPricedProduct(row),subcategoryId:row.subcategory_id??undefined})));
        if(rows.length<size)break;
      }
      return [...new Map(items.map(item=>[item.id,item])).values()];
    },
    enabled: !!sellerId,
  });
}
