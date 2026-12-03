import { createClient } from "@supabase/supabase-js";

const url=import.meta.env.VITE_KIVORA_SUPABASE_URL?.trim();
const key=import.meta.env.VITE_KIVORA_SUPABASE_PUBLISHABLE_KEY?.trim();
function publicKey(value){
  if(!value)return false;
  if(value.startsWith("sb_publishable_"))return true;
  try{
    const payload=value.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");
    return JSON.parse(atob(payload)).role==="anon";
  }catch{return false;}
}
function validUrl(value){
  try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==="/";}catch{return false;}
}
export const configured=validUrl(url)&&publicKey(key);
const client=configured?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}):null;

export async function catalogue({search="",category="",promotion=false,offset=0,signal}){
  if(!client)throw Error("Mobile catalogue configuration is missing.");
  let q=client.from("storefront_product_prices")
    .select("id,name,description,price,old_price,image_url,stock,category,price_status,promotion_ends_at",{count:"exact"})
    .gt("stock",0).not("price","is",null);
  if(category)q=q.eq("category",category);
  if(promotion)q=q.eq("price_status","promotion");
  const terms=[...new Set(search.trim().slice(0,120).toLowerCase().match(/[\p{L}\p{N}]+/gu)??[])].slice(0,12);
  for(const term of terms)q=q.or("name.ilike.*"+term+"*,category.ilike.*"+term+"*,description.ilike.*"+term+"*");
  const {data,error,count}=await q.order("created_at",{ascending:false}).order("id",{ascending:true}).range(offset,offset+23).abortSignal(signal);
  if(error)throw error;
  return {items:(data??[]).filter(p=>typeof p.price==="number"&&Number.isFinite(p.price)&&p.price>=0),total:count,next:offset+24};
}
export async function productDetail(id,signal){
  if(!client)throw Error("Mobile catalogue configuration is missing.");
  const {data,error}=await client.from("storefront_product_prices").select("id,name,description,price,old_price,image_url,image_urls,stock,category").eq("id",id).maybeSingle().abortSignal(signal);
  if(error)throw error;
  return data;
}

export async function categories(signal){
  if(!client)throw Error("Missing public configuration");
  const {data,error}=await client.from("categories").select("id,name,slug,image_url").order("sort_order",{ascending:true}).order("name",{ascending:true}).limit(100).abortSignal(signal);
  if(error)throw error;
  return data??[];
}
export async function banners(signal){
  if(!client)throw Error("Missing public configuration");
  const {data,error}=await client.from("banners").select("id,title,image_url").eq("is_active",true).order("sort_order",{ascending:true}).order("created_at",{ascending:false}).limit(8).abortSignal(signal);
  if(error)throw error;
  return data??[];
}
