import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PRICED_PRODUCT_FIELDS, toPricedProduct } from "./products";
import { validStorefrontPrice } from "./pricing";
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
      for(let i=0;i<unique.length;i+=50){
        const {data,error,count}=await supabase.from("storefront_product_prices")
          .select(PRICED_PRODUCT_FIELDS,{count:"exact"}).in("id",unique.slice(i,i+50)).abortSignal(signal);
        if(error)throw error;
        if(count!==(data?.length??0))throw Error("Incomplete shopping prices");
        for(const row of data??[]){
          if(!validStorefrontPrice(row)){if(row.id)conflicts.add(row.id);continue;}
          products[row.id]=toPricedProduct(row);
        }
      }
      return {products,conflicts:[...conflicts]};
    },
  });
}
