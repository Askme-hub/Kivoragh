import { useEffect } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useShop, type Product } from "./store";
import { validStorefrontPrice, PRICE_REFRESH_MS } from "./pricing";
import type { Database } from "@/integrations/supabase/types";

export type DbProduct = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  old_price: number | null;
  image_url: string | null;
  stock: number;
  discount: number | null;
  category: string | null;
  seller_id?: string | null;
};

export const toProduct = (p: DbProduct): Product => ({
  id: p.id,
  name: p.name,
  price: Number(p.price),
  oldPrice: p.old_price != null ? Number(p.old_price) : undefined,
  image: p.image_url ?? "",
  stock: p.stock,
  discount: p.discount ?? undefined,
  sellerId: p.seller_id ?? undefined,
  category: p.category ?? undefined,
  description: p.description ?? undefined,
});

export type PricedProductRow=Database["public"]["Views"]["storefront_product_prices"]["Row"];
export function toPricedProduct(row:Omit<PricedProductRow,"image_urls"|"created_at"|"approval_status"|"subcategory_id">):Product{
  if(!validStorefrontPrice(row))throw Error("Product price unavailable");
  return {...toProduct({...row,price:row.price}),regularPrice:row.regular_price,priceStatus:row.price_status as "regular"|"promotion",promotionEndsAt:row.promotion_ends_at??undefined};
}
export const PRICED_PRODUCT_FIELDS="id,name,description,price,old_price,image_url,stock,discount,category,seller_id,regular_price,price_status,promotion_ends_at" as const;

export const PRODUCT_FIELDS = "id,name,description,price,old_price,image_url,stock,discount,category,seller_id" as const;

// Public vendor classification is authoritative; never infer food from product names.
export async function foodSellerIds():Promise<string[]>{
  const {data,error}=await (supabase as any).rpc("public_food_sellers");
  if(error)throw error;
  return [...new Set<string>((data??[]).map((s:{user_id:string})=>s.user_id).filter((id:string)=>/^[0-9a-f-]{36}$/i.test(id)))];
}
export function useProducts(category?: string) {
  return useQuery({
    refetchInterval: PRICE_REFRESH_MS,
    queryKey: ["products", "available", category ?? "all"],
    queryFn: async () => {
      let q = supabase.from("storefront_product_prices").select(PRICED_PRODUCT_FIELDS).not("price","is",null).eq("approval_status", "approved").gt("stock",0).order("created_at", { ascending: false });
      const food=await foodSellerIds();
      if(food.length)q=q.or("seller_id.is.null,seller_id.not.in.("+food.join(",")+")");
      if (category) q = q.eq("category", category);
      const { data, error } = await q;
      if (error) throw error;
      return (data??[]).map(toPricedProduct);
    },
  });
}

export type CatalogueSort = "newest" | "price-low" | "price-high" | "name";

export function useCataloguePages(category: string, sort: CatalogueSort, _inStock: boolean, subcategoryId?:string) {
  const size = 24;
  return useInfiniteQuery({
    refetchInterval: PRICE_REFRESH_MS,
    queryKey: ["products", "catalogue-pages", category, sort, "available", subcategoryId??null],
    initialPageParam: 0,
    queryFn: async ({pageParam, signal}) => {
      let q = supabase.from("storefront_product_prices").select(PRICED_PRODUCT_FIELDS, { count: "exact" }).not("price","is",null).eq("approval_status","approved");
      const food=await foodSellerIds();
      if(food.length)q=q.or("seller_id.is.null,seller_id.not.in.("+food.join(",")+")");
      if (category) q = q.eq("category",category);
      if (subcategoryId) q=q.eq("subcategory_id",subcategoryId);
      q = q.gt("stock",0);
      if (sort === "price-low" || sort === "price-high") q = q.order("price",{ascending:sort==="price-low"});
      else if (sort === "name") q = q.order("name",{ascending:true});
      else q = q.order("created_at",{ascending:false});
      const {data,error,count} = await q.order("id",{ascending:true}).range(pageParam,pageParam+size-1).abortSignal(signal);
      if (error) throw error;
      return {items:(data??[]).map(toPricedProduct), total:count, offset:pageParam};
    },
    getNextPageParam: last => last.items.length === size && (last.total == null || last.offset+size<last.total) ? last.offset+size : undefined,
  });
}

/** Small, separately cached homepage sections; do not truncate the full catalogue query. */
export function useProductPreview(category: string | undefined, limit: number, enabled = true) {
  return useQuery({
    refetchInterval: PRICE_REFRESH_MS,
    queryKey: ["products","preview",category??"all",limit,"available"],
    enabled,
    queryFn: async ({signal}) => {
      let q=supabase.from("storefront_product_prices").select(PRICED_PRODUCT_FIELDS).not("price","is",null).eq("approval_status","approved").gt("stock",0);
      const food=await foodSellerIds();
      if(food.length)q=q.or("seller_id.is.null,seller_id.not.in.("+food.join(",")+")");
      if(category) q=q.eq("category",category);
      const {data,error}=await q.order("created_at",{ascending:false}).order("id",{ascending:true}).limit(limit).abortSignal(signal);
      if(error) throw error;
      return (data??[]).map(toPricedProduct);
    },
  });
}

export function useProductsByIds(ids: string[],availableOnly=false, marketplaceOnly=false) {
  const unique = [...new Set(ids)].sort();
  return useQuery({
    refetchInterval: PRICE_REFRESH_MS,
    queryKey: ["products","by-ids",unique,availableOnly,marketplaceOnly],
    enabled: unique.length>0,
    queryFn: async ({signal}) => {
      const items: Product[]=[];
      const food=marketplaceOnly?new Set(await foodSellerIds()):null;
      for(let i=0;i<unique.length;i+=100){
        let q=supabase.from("storefront_product_prices").select(PRICED_PRODUCT_FIELDS).not("price","is",null).eq("approval_status","approved").in("id",unique.slice(i,i+100));
        if(availableOnly)q=q.gt("stock",0);
        const {data,error}=await q.abortSignal(signal);
        if(error) throw error;
        items.push(...(data??[]).filter(row=>!food||!row.seller_id||!food.has(row.seller_id)).map(toPricedProduct));
      }
      return items;
    },
  });
}

/** Coalesce realtime bursts; keep cart stock refresh independent of catalogue queries. */
export function useLiveStock() {
  const qc = useQueryClient();
  const syncStock = useShop(s=>s.syncStock);
  useEffect(()=>{
    let cancelled=false, timer: ReturnType<typeof setTimeout> | undefined;
    let checkCart=false;
    let revision=0;
    const refreshCart=async()=>{
      const current=++revision;
      const ids=[...new Set(useShop.getState().cart.map(c=>c.product.id))];
      if(!ids.length)return;
      const map: Record<string,number>={};
      for(let i=0;i<ids.length;i+=100){
        const {data,error}=await supabase.from("products").select("id,stock").in("id",ids.slice(i,i+100));
        if(error||cancelled||current!==revision||!data)return;
        for(const row of data)map[row.id]=row.stock;
      }
      if(!cancelled&&current===revision)syncStock(map);
    };
    const schedule=(cartChanged:boolean)=>{
      checkCart ||= cartChanged;
      if(timer||document.visibilityState==="hidden")return;
      timer=setTimeout(()=>{
        timer=undefined;
        if(cancelled||document.visibilityState==="hidden")return;
        void qc.invalidateQueries({queryKey:["products"]});
        void qc.invalidateQueries({queryKey:["products-grouped"]});
        void qc.invalidateQueries({queryKey:["store-products"]});
        void qc.invalidateQueries({queryKey:["pos-products"]});
        if(checkCart){checkCart=false;void refreshCart();}
      },1000);
    };
    void refreshCart();
    const channel=supabase.channel(`products-stock-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes",{event:"*",schema:"public",table:"products"},payload=>{
        const id=(payload.new as {id?:string})?.id??(payload.old as {id?:string})?.id;
        schedule(!id||useShop.getState().cart.some(c=>c.product.id===id));
      }).subscribe(status=>{if(status==="SUBSCRIBED"&&!cancelled)schedule(true);});
    const resume=()=>{if(document.visibilityState==="visible")schedule(true);};
    document.addEventListener("visibilitychange",resume);
    window.addEventListener("online",resume);
    return()=>{cancelled=true;clearTimeout(timer);document.removeEventListener("visibilitychange",resume);window.removeEventListener("online",resume);void supabase.removeChannel(channel);};
  },[qc,syncStock]);
}
