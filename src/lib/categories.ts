import { useQuery } from "@tanstack/react-query";
import { useCatalogueRealtime } from "./catalogue-realtime";
import { supabase } from "@/integrations/supabase/client";
import c0 from "@/assets/categories/automobile.jpg.asset.json";
import c1 from "@/assets/categories/baby-products.jpg.asset.json";
import c2 from "@/assets/categories/books.jpg.asset.json";
import c3 from "@/assets/categories/computing.jpg.asset.json";
import c4 from "@/assets/categories/electronics.jpg.asset.json";
import c5 from "@/assets/categories/fashion.jpg.asset.json";
import c6 from "@/assets/categories/gaming.jpg.asset.json";
import c7 from "@/assets/categories/groceries.jpg.asset.json";
import c8 from "@/assets/categories/health-beauty.jpg.asset.json";
import c9 from "@/assets/categories/home-office.jpg.asset.json";
import c10 from "@/assets/categories/phones-tablets.jpg.asset.json";
import c11 from "@/assets/categories/sporting-goods.jpg.asset.json";

/** Built-in photos used when a category has no custom image. */
export const DEFAULT_CATEGORY_IMAGES: Record<string, string> = {
  "automobile": c0.url,
  "baby-products": c1.url,
  "books": c2.url,
  "computing": c3.url,
  "electronics": c4.url,
  "fashion": c5.url,
  "gaming": c6.url,
  "groceries": c7.url,
  "prepared-meals": c7.url,
  "bakery-snacks": c7.url,
  "drinks": c7.url,
  "health-beauty": c8.url,
  "home-office": c9.url,
  "phones-tablets": c10.url,
  "sporting-goods": c11.url,
};

export type Category = {
  id: string;
  name: string;
  slug: string;
  image_url: string | null;
  sort_order: number;
};

export const CATEGORIES_KEY = ["categories"] as const;

async function fetchCategories(): Promise<Category[]> {
  const { data, error } = await supabase
    .from("categories")
    .select("id,name,slug,image_url,sort_order")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as Category[]).map((c) => ({
    ...c,
    image_url: c.image_url || DEFAULT_CATEGORY_IMAGES[c.slug] || null,
  }));
}

/** Categories with live realtime updates (admin changes appear instantly). */
export function useCategories() {
  useCatalogueRealtime("categories");

  return useQuery({ queryKey: CATEGORIES_KEY, staleTime: 5 * 60_000, queryFn: fetchCategories });
}

export type Subcategory = {
  id:string; category_id:string; category_name:string; group_name:string;
  name:string; image_url:string|null; sort_order:number;
};
export const SUBCATEGORIES_KEY=["category_subcategories"] as const;
export function useSubcategories(categoryId?:string){
  return useQuery({
    queryKey:[...SUBCATEGORIES_KEY,categoryId??""],
    enabled:!!categoryId,
    staleTime:60_000,
    queryFn:async({signal}):Promise<Subcategory[]>=>{
      if(!categoryId)return [];
      const {data,error}=await supabase.from("category_subcategories")
        .select("id,category_id,category_name,group_name,name,image_url,sort_order")
        .eq("category_id",categoryId)
        .order("group_name",{ascending:true})
        .order("sort_order",{ascending:true})
        .order("name",{ascending:true})
        .order("id",{ascending:true})
        .abortSignal(signal);
      if(error)throw error;
      return data??[];
    },
  });
}
/** Every subcategory, read once, so search can match section names. */
export function useAllSubcategories(){
  return useQuery({
    queryKey:[...SUBCATEGORIES_KEY,"all"],
    staleTime:5*60_000,
    queryFn:async({signal}):Promise<Subcategory[]>=>{
      const all:Subcategory[]=[];
      for(;;){
        const {data,error}=await supabase.from("category_subcategories")
          .select("id,category_id,category_name,group_name,name,image_url,sort_order")
          .order("id",{ascending:true}).range(all.length,all.length+999).abortSignal(signal);
        if(error)throw error;
        all.push(...(data??[]));
        if(!data?.length||data.length<1000)return all;
      }
    },
  });
}
export function groupSubcategories(items:Subcategory[]){
  const groups=new Map<string,Subcategory[]>();
  for(const item of items){
    const key=item.group_name.toLowerCase();
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(item);
  }
  return Array.from(groups.values()).map(items=>({name:items[0].group_name,items}));
}
