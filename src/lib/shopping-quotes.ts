import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PRODUCT_FIELDS, toProduct, type DbProduct } from "./products";
import type { Product } from "./store";

export type ShoppingQuotes={products:Record<string,Product>;conflicts:string[]};
export function useShoppingQuotes(ids:string[]){
  const unique=[...new Set(ids)].sort();
  return useQuery({
    queryKey:["products","shopping-quotes",unique],
    enabled:unique.length>0,
    staleTime:0,
    refetchInterval:30_000,
    queryFn:async({signal}):Promise<ShoppingQuotes>=>{
      const products:Record<string,Product>={};
      const conflicts=new Set<string>();
      const prices=new Map<string,number>();
      const now=new Date().toISOString();
      for(let i=0;i<unique.length;i+=50){
        const batch=unique.slice(i,i+50);
        const [catalogue,offers]=await Promise.all([
          supabase.from("products").select(PRODUCT_FIELDS,{count:"exact"}).eq("approval_status","approved").in("id",batch).abortSignal(signal),
          supabase.from("flash_sale_items").select("product_id,sale_price,flash_sales!inner(active,starts_at,ends_at)",{count:"exact"}).in("product_id",batch).eq("flash_sales.active",true).lte("flash_sales.starts_at",now).gt("flash_sales.ends_at",now).abortSignal(signal),
        ]);
        if(catalogue.error)throw catalogue.error;
        if(offers.error)throw offers.error;
        if(catalogue.count!==(catalogue.data?.length??0)||offers.count!==(offers.data?.length??0))throw Error("Incomplete shopping prices");
        for(const row of catalogue.data??[]){
          const p=toProduct(row as DbProduct);
          if(!Number.isFinite(p.price)||p.price<0){conflicts.add(p.id);continue;}
          products[p.id]=p;
        }
        for(const row of offers.data??[]){
          const price=Number(row.sale_price),prior=prices.get(row.product_id);
          if(!Number.isFinite(price)||price<0||(prior!==undefined&&prior!==price)){conflicts.add(row.product_id);continue;}
          prices.set(row.product_id,price);
        }
      }
      for(const [id,price] of prices){
        const p=products[id];
        if(!p)continue;
        products[id]={...p,price,oldPrice:price<p.price?p.price:undefined,discount:price<p.price&&p.price>0?Math.round(100*(p.price-price)/p.price):undefined};
      }
      return {products,conflicts:[...conflicts]};
    },
  });
}
