import { createClient } from "@supabase/supabase-js";
import {secureSessionAvailable,secureSessionStorage} from "./secure-session";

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
const client=configured?createClient(url,key,{auth:{storageKey:"kivora-public-catalogue",persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}):null;
export const accountClient=configured?createClient(url,key,{auth:{storageKey:"kivora-mobile-account-memory",persistSession:secureSessionAvailable,...(secureSessionAvailable?{storage:secureSessionStorage}:{}),autoRefreshToken:true,detectSessionInUrl:false,flowType:"pkce"}}):null;

const websiteOrigin="https://kivoragh.shop";
const categoryAssets=import.meta.glob("../../src/assets/categories/*.jpg.asset.json",{eager:true,import:"default"});
const defaultCategoryImages=Object.fromEntries(Object.entries(categoryAssets).map(([path,asset])=>[path.split("/").pop().replace(".jpg.asset.json",""),new URL(asset.url,websiteOrigin).href]));
for(const slug of ["prepared-meals","bakery-snacks","drinks"])defaultCategoryImages[slug]=defaultCategoryImages.groceries;
function imageUrl(value){
  if(!value)return null;
  try{const u=new URL(value,websiteOrigin);return u.protocol==="https:"?u.href:null;}catch{return null;}
}
async function withDeadline(query,signal){
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  if(signal?.aborted)cancel();else signal?.addEventListener("abort",cancel,{once:true});
  let timedOut=false;
  const timer=setTimeout(()=>{timedOut=true;controller.abort();},20000);
  try{
    const result=await query.abortSignal(controller.signal);
    if(timedOut)throw Error("Request timed out. Please retry.");
    return result;
  }finally{clearTimeout(timer);signal?.removeEventListener("abort",cancel);}
}

export async function catalogue({search="",category="",subcategory="",promotion=false,offset=0,signal}){
  if(!client)throw Error("Mobile catalogue configuration is missing.");
  let q=client.from("storefront_product_prices")
    .select("id,name,description,price,old_price,image_url,stock,category,price_status,promotion_ends_at")
    .eq("approval_status","approved").gt("stock",0).not("price","is",null);
  if(category)q=q.eq("category",category);
  if(subcategory)q=q.eq("subcategory_id",subcategory);
  if(promotion)q=q.eq("price_status","promotion");
  const terms=[...new Set(search.trim().slice(0,120).toLowerCase().match(/[\p{L}\p{N}]+/gu)??[])].slice(0,12);
  for(const term of terms)q=q.or("name.ilike.*"+term+"*,category.ilike.*"+term+"*,description.ilike.*"+term+"*");
  const {data,error}=await withDeadline(q.order("created_at",{ascending:false}).order("id",{ascending:true}).range(offset,offset+24),signal);
  if(error)throw error;
  const rows=data??[];
  return {items:rows.slice(0,24).filter(p=>typeof p.price==="number"&&Number.isFinite(p.price)&&p.price>=0),hasMore:rows.length>24,next:offset+24};
}
export async function productDetail(id,signal){
  if(!client)throw Error("Mobile catalogue configuration is missing.");
  const {data,error}=await withDeadline(client.from("storefront_product_prices").select("id,name,description,price,old_price,image_url,image_urls,stock,category,seller_id").eq("id",id).eq("approval_status","approved").maybeSingle(),signal);
  if(error)throw error;
  return data;
}

export async function categories(signal){
  if(!client)throw Error("Missing public configuration");
  const {data,error}=await withDeadline(client.from("categories").select("id,name,slug,image_url").order("sort_order",{ascending:true}).order("name",{ascending:true}).limit(100),signal);
  if(error)throw error;
  return (data??[]).map(c=>({...c,image_url:imageUrl(c.image_url),fallback_image:defaultCategoryImages[c.slug]??null}));
}
export async function banners(signal){
  if(!client)throw Error("Missing public configuration");
  const {data,error}=await withDeadline(client.from("banners").select("id,title,image_url").eq("is_active",true).order("sort_order",{ascending:true}).order("created_at",{ascending:false}).limit(8),signal);
  if(error)throw error;
  return (data??[]).map(b=>({...b,image_url:imageUrl(b.image_url)}));
}

export async function subcategories(id,signal){
  if(!client)throw Error("Missing public configuration");
  const {data,error}=await withDeadline(client.from("category_subcategories").select("id,name,group_name,image_url").eq("category_id",id).order("group_name").order("sort_order").order("name").limit(300),signal);
  if(error)throw error;
  return (data??[]).map(c=>({...c,image_url:imageUrl(c.image_url)}));
}
export async function savedProducts(ids,signal){
  if(!client)throw Error("Missing public configuration");
  const rows=[];
  for(let i=0;i<ids.length;i+=50){
    const {data,error}=await withDeadline(client.from("storefront_product_prices").select("id,name,price,old_price,image_url,stock,category").eq("approval_status","approved").in("id",ids.slice(i,i+50)),signal);
    if(error)throw error;
    rows.push(...(data??[]));
  }
  return rows;
}
