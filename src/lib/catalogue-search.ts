import { useInfiniteQuery,useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PRICED_PRODUCT_FIELDS,toPricedProduct } from "./products";
import { PRICE_REFRESH_MS } from "./pricing";

export type SearchSort="newest"|"price-low"|"price-high"|"name";
import { searchTerms } from "./search-terms";
import { useAllSubcategories } from "./categories";
import { matchingSections,sectionIdsByTerm } from "./subcategory-search";
export { cleanSearch, searchTerms } from "./search-terms";
function matchingProducts(terms:string[],sectionIds:string[][]){
  let query=supabase.from("storefront_product_prices").select(PRICED_PRODUCT_FIELDS,{count:"exact"}).not("price","is",null).eq("approval_status","approved").gt("stock",0);
  terms.forEach((term,i)=>{
    const pattern="*"+term+"*";
    // A product also matches a word through the subcategory it sits in.
    const ids=sectionIds[i]??[];
    query=query.or("name.ilike."+pattern+",category.ilike."+pattern+",description.ilike."+pattern+(ids.length?",subcategory_id.in.("+ids.join(",")+")":""));
  });
  return query;
}
/** Subcategories whose name fits the search, offered as shortcuts beside the products. */
export function useSearchSections(value:string){
  const terms=searchTerms(value);
  const sections=useAllSubcategories();
  return matchingSections(terms,sections.data??[]);
}
export function useSearchPages(value:string,sort:SearchSort,_inStock:boolean){
  const terms=searchTerms(value);
  const sections=useAllSubcategories();
  // Wait for the section names; if they cannot be read, search the product text alone.
  const sectionIds=sectionIdsByTerm(terms,sections.data??[]);
  return useInfiniteQuery({
    refetchInterval:PRICE_REFRESH_MS,
    queryKey:["products","search-pages",terms,sort,"available",sectionIds],
    enabled:terms.length>0&&!sections.isPending,
    initialPageParam:0,
    staleTime:30_000,
    queryFn:async({pageParam,signal})=>{
      let query=matchingProducts(terms,sectionIds);
      query=query.eq("product_type","marketplace");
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
      query=query.eq("product_type","marketplace");
      for(const term of terms)query=query.ilike("name","%"+term+"%");
      const {data,error}=await query.order("name",{ascending:true}).order("id",{ascending:true}).limit(6).abortSignal(signal);
      if(error)throw error;
      return (data??[]).map(toPricedProduct);
    },
  });
}
