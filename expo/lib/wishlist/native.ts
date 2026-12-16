import { authClient } from "@/lib/auth/client";
import { BACKEND_PUBLIC_KEY,BACKEND_URL } from "@/lib/config";
import { toProduct,type PricedRow,type Product } from "@/lib/catalog/pricing";
import { PRICED_FIELDS } from "@/lib/catalog/queries";
import { readRows } from "@/lib/catalog/rest";
import { useAccountWishlist } from "./use-account";
import type { Credentials } from "./api";
export type SavedProduct=Product & {detailsUnavailable?:true};
const placeholder=(id:string):SavedProduct=>({id,name:"Saved item (details unavailable)",price:Number.NaN,regularPrice:Number.NaN,priceStatus:"regular",stock:0,image:"",images:[],productType:"marketplace",detailsUnavailable:true});
async function credentials(owner:string):Promise<Credentials>{
  const {data,error}=await authClient.getSession();
  if(error||data.session?.user.id!==owner)throw Error("Sign in again");
  return {url:BACKEND_URL,key:BACKEND_PUBLIC_KEY,token:data.session.access_token,userId:owner};
}
async function hydrate(ids:string[],signal:AbortSignal):Promise<SavedProduct[]>{
  const products=new Map<string,Product>();
  for(let i=0;i<ids.length;i+=40){
    const batch=ids.slice(i,i+40);
    try{
      const {rows}=await readRows<PricedRow>("storefront_product_prices","select="+PRICED_FIELDS+"&approval_status=eq.approved&id="+encodeURIComponent("in.("+batch.join(",")+")"),{signal});
      for(const row of rows){try{const p=toProduct(row);if(batch.includes(p.id))products.set(p.id,p);}catch{/* unpriced */}}
    }catch{if(signal.aborted)throw Error("Cancelled");}
  }
  return ids.map(id=>products.get(id)??placeholder(id));
}
export function useNativeWishlist(owner:string|null){return useAccountWishlist<SavedProduct>(owner,credentials,hydrate);}
