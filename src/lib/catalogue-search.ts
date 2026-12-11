import { useInfiniteQuery,useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PRICED_PRODUCT_FIELDS,toPricedProduct,foodSellerIds } from "./products";
import { PRICE_REFRESH_MS } from "./pricing";

export type SearchSort="newest"|"price-low"|"price-high"|"name";
import { searchTerms } from "./search-terms";
export { cleanSearch, searchTerms } from "./search-terms";
function matchingProducts(terms:string[]){
  let query=supabase.from("storefront_product_prices").select(PRICED_PRODUCT_FIELDS,{count:"exact"}).not("price","is",null).eq("approval_status","approved").gt("stock",0);
  for(const term of terms){
    const pattern="*"+term+"*";
    query=query.or("name.ilike."+pattern+",category.ilike."+pattern+",description.ilike."+pattern);
  }
  return query;
}
export function useSearchPages(value:string,sort:SearchSort,_inStock:boolean){
  const terms=searchTerms(value);
  return useInfiniteQuery({
    refetchInterval:PRICE_REFRESH_MS,
    queryKey:["products","search-pages",terms,sort,"available"],
    enabled:terms.length>0,
    initialPageParam:0,
    staleTime:30_000,
    queryFn:async({pageParam,signal})=>{
      let query=matchingProducts(terms);
      const food=await foodSellerIds();
      if(food.length)query=query.or("seller_id.is.null,seller_id.not.in.("+food.join(",")+")");
      if(sort==="price-low"||sort==="price-high")query=query.order("price",{ascending:sort==="price-low"});
      else if(sort==="name")query=query.order("name",{ascending:true});
      else query=query.order("created_at",{ascending:false});
      const {data,error,count}=await query.order("id",{ascending:true}).range(pageParam,pageParam+23).abortSignal(signal);
      if(error)throw error;
      return {items:(data??[]).map(toPricedProduct),total:count,offset:pageParam};
    },
    getNextPageParam:last=>last.items.length===24&&(last.total===null||last.offset+24<last.total)?last.offset+24:undefined,
  });
}
export function useSearchSuggestions(value:string,enabled:boolean){
  const terms=searchTerms(value);
  return useQuery({
    refetchInterval:PRICE_REFRESH_MS,
    queryKey:["products","search-suggestions",terms,"available"],
    enabled:enabled&&terms.join("").length>=2,
    staleTime:60_000,
    queryFn:async({signal})=>{
      let query=supabase.from("storefront_product_prices").select(PRICED_PRODUCT_FIELDS).not("price","is",null).eq("approval_status","approved").gt("stock",0);
      const food=await foodSellerIds();
      if(food.length)query=query.or("seller_id.is.null,seller_id.not.in.("+food.join(",")+")");
      for(const term of terms)query=query.ilike("name","%"+term+"%");
      const {data,error}=await query.order("name",{ascending:true}).order("id",{ascending:true}).limit(6).abortSignal(signal);
      if(error)throw error;
      return (data??[]).map(toPricedProduct);
    },
  });
}
