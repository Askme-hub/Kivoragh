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

export async function catalogue({search="",offset=0,signal}){
  if(!client)throw Error("Mobile catalogue configuration is missing.");
  let q=client.from("storefront_product_prices")
    .select("id,name,description,price,old_price,image_url,stock,category",{count:"exact"})
    .gt("stock",0).not("price","is",null);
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
