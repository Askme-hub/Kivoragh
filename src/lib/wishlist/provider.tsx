import { createContext, useContext, type ReactNode } from "react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { PRICED_PRODUCT_FIELDS, toPricedProduct } from "@/lib/products";
import { useShop, type Product } from "@/lib/store";
import { useAccountWishlist } from "./use-account";
import { isId, type Credentials } from "./api";

type SavedProduct = Product & { detailsUnavailable?: true };
const placeholder = (id:string):SavedProduct => ({id,name:"Saved item (details unavailable)",image:"",price:Number.NaN,stock:0,detailsUnavailable:true});
async function credentials(owner:string):Promise<Credentials> {
  const {data,error}=await supabase.auth.getSession();
  if(error || data.session?.user.id!==owner)throw Error("Sign in again");
  return {url:import.meta.env.VITE_SUPABASE_URL,key:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,token:data.session.access_token,userId:owner};
}
async function hydrate(ids:string[],signal:AbortSignal):Promise<SavedProduct[]> {
  const products=new Map<string,Product>();
  for(let i=0;i<ids.length;i+=40){
    const batch=ids.slice(i,i+40);
    try{
      const {data,error}=await supabase.from("storefront_product_prices").select(PRICED_PRODUCT_FIELDS).eq("approval_status","approved").in("id",batch).abortSignal(signal);
      if(error)throw error;
      for(const row of data??[]){try{if(row.id&&batch.includes(row.id))products.set(row.id,toPricedProduct(row));}catch{/* unpriced */}}
    }catch{if(signal.aborted)throw Error("Cancelled");}
  }
  return ids.map(id=>products.get(id)??placeholder(id));
}
type WishlistState = {
  items:SavedProduct[]; signedIn:boolean; ready:boolean; loading:boolean; busy:boolean; error:boolean; message:string;
  localCount:number; refresh:()=>Promise<void>; setSaved:(p:Product,save:boolean)=>Promise<boolean>; importLocal:()=>Promise<number>;
};
const Context=createContext<WishlistState|null>(null);
export function WishlistProvider({children}:{children:ReactNode}) {
  const auth=useAuth();
  const owner=auth.loading?null:auth.user?.id??null;
  const local=useShop(s=>s.wishlist);
  const account=useAccountWishlist<SavedProduct>(owner,credentials,hydrate);
  const guest=!auth.loading&&!owner;
  const setSaved=async(p:Product,save:boolean)=>{
    if(!isId(p.id)||auth.loading)return false;
    if(owner){
      return (await account.change([p],save)).includes(p.id);
    }
    // Never use another account's data as the guest list.
    const {data,error}=await supabase.auth.getSession().catch(()=>({data:{session:null},error:true}));
    if(error||data.session)return false;
    const store=useShop.getState();
    const exists=store.wishlist.some(w=>w.id===p.id);
    if(exists!==save)store.toggleWishlist(p);
    return true;
  };
  const importLocal=async()=>{
    if(!owner||!account.ready||account.busy)return 0;
    const candidates=useShop.getState().wishlist.filter(p=>isId(p.id));
    const imported=await account.change(candidates,true);
    if(imported.length){
      const ids=new Set(imported);
      useShop.setState(s=>({wishlist:s.wishlist.filter(p=>!ids.has(p.id))}));
    }
    return imported.length;
  };
  return <Context.Provider value={{
    items:owner?account.items:guest?local:[],
    signedIn:!!owner,ready:guest||account.ready,loading:auth.loading||account.loading,busy:account.busy,error:account.error,message:account.message,
    localCount:owner?local.length:0,refresh:account.refresh,setSaved,importLocal
  }}>{children}</Context.Provider>;
}
export function useWishlist(){const value=useContext(Context);if(!value)throw Error("WishlistProvider missing");return value;}
