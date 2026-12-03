import { useInfiniteQuery,useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PRODUCT_FIELDS,toProduct,type DbProduct } from "./products";

export type SearchSort="newest"|"price-low"|"price-high"|"name";
export function cleanSearch(value:string){return value.trim().replace(/\s+/g," ").slice(0,120);}
export function searchTerms(value:string){
  // Only letters and numbers may enter a PostgREST filter expression.
  return [...new Set((cleanSearch(value).toLowerCase().match(/[\p{L}\p{N}]+/gu)??[]))].slice(0,12);
}
function matchingProducts(terms:string[]){
  let query=supabase.from("products").select(PRODUCT_FIELDS,{count:"exact"}).eq("approval_status","approved");
  for(const term of terms){
    const pattern="*"+term+"*";
    query=query.or("name.ilike."+pattern+",category.ilike."+pattern+",description.ilike."+pattern);
  }
  return query;
}
export function useSearchPages(value:string,sort:SearchSort,inStock:boolean){
  const terms=searchTerms(value);
  return useInfiniteQuery({
    queryKey:["products","search-pages",terms,sort,inStock],
    enabled:terms.length>0,
    initialPageParam:0,
    staleTime:30_000,
    queryFn:async({pageParam,signal})=>{
      let query=matchingProducts(terms);
      if(inStock)query=query.gt("stock",0);
      if(sort==="price-low"||sort==="price-high")query=query.order("price",{ascending:sort==="price-low"});
      else if(sort==="name")query=query.order("name",{ascending:true});
      else query=query.order("created_at",{ascending:false});
      const {data,error,count}=await query.order("id",{ascending:true}).range(pageParam,pageParam+23).abortSignal(signal);
      if(error)throw error;
      return {items:(data??[]).map(p=>toProduct(p as DbProduct)),total:count,offset:pageParam};
    },
    getNextPageParam:last=>last.items.length===24&&(last.total===null||last.offset+24<last.total)?last.offset+24:undefined,
  });
}
export function useSearchSuggestions(value:string,enabled:boolean){
  const terms=searchTerms(value);
  return useQuery({
    queryKey:["products","search-suggestions",terms],
    enabled:enabled&&terms.join("").length>=2,
    staleTime:60_000,
    queryFn:async({signal})=>{
      let query=supabase.from("products").select(PRODUCT_FIELDS).eq("approval_status","approved");
      for(const term of terms)query=query.ilike("name","%"+term+"%");
      const {data,error}=await query.order("name",{ascending:true}).order("id",{ascending:true}).limit(6).abortSignal(signal);
      if(error)throw error;
      return (data??[]).map(p=>toProduct(p as DbProduct));
    },
  });
}
