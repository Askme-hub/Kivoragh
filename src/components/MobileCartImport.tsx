import {useEffect,useState,useRef} from "react";
import {supabase} from "@/integrations/supabase/client";
import {useShop} from "@/lib/store";
import {PRICED_PRODUCT_FIELDS,toPricedProduct} from "@/lib/products";
import {validStorefrontPrice} from "@/lib/pricing";
import {CART_PREFIX,parseCartHash} from "@/lib/mobile-cart-transfer";

export function MobileCartImport(){
 const [hash,setHash]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false);
 useEffect(()=>{const read=()=>setHash(window.location.hash);read();window.addEventListener("hashchange",read);return()=>window.removeEventListener("hashchange",read)},[]);
 const items=parseCartHash(hash);
 const clear=()=>{window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search);setHash("");setError("")};
 async function importCart(){
  if(!items||lock.current)return;
  lock.current=true;setBusy(true);setError("");
  const before=JSON.stringify(useShop.getState().cart);
  try{
   const {data,error,count}=await supabase.from("storefront_product_prices").select(PRICED_PRODUCT_FIELDS,{count:"exact"}).eq("approval_status","approved").in("id",items.map(i=>i.id));
   if(error||count!==(data?.length??0))throw Error("Unable to confirm current product prices.");
   const byId=new Map<string,ReturnType<typeof toPricedProduct>>();
   for(const row of data??[]){
    if(!validStorefrontPrice(row)||!row.id||byId.has(row.id))throw Error("Some product prices could not be verified.");
    byId.set(row.id,toPricedProduct(row));
   }
   const cart=items.map(i=>{const p=byId.get(i.id);if(!p||!Number.isSafeInteger(p.stock)||i.qty>(p.stock??0))throw Error("Some items are unavailable or have insufficient stock. Your website cart has not changed.");return {product:p,qty:i.qty}});
   if(window.location.hash!==hash||JSON.stringify(useShop.getState().cart)!==before)throw Error("The cart changed. Please review the import again.");
   useShop.setState({cart});clear();
  }catch(e){setError(e instanceof Error?e.message:"Unable to import cart.")}
  finally{lock.current=false;setBusy(false)}
 }
 if(!hash.startsWith(CART_PREFIX))return null;
 return <section className="my-3 rounded-xl border border-primary/40 bg-card p-4" aria-label="Import Kivora app cart">
  <h2 className="font-bold">Continue from the Kivora app</h2>
  <p className="mt-2 text-sm text-muted-foreground">{items?"Import "+items.length+" product line(s) from your app. This replaces your website cart only if you confirm. Current prices and stock will be checked before importing. No order or payment will be created.":"This cart transfer is invalid. Return to the app to try again."}</p>
  {error&&<p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
  <div className="mt-3 flex flex-wrap gap-2">
   {items&&<button type="button" disabled={busy} onClick={()=>void importCart()} className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-50">{busy?"Checking products…":"Replace website cart"}</button>}
   <button type="button" disabled={busy} onClick={clear} className="min-h-11 rounded-lg border border-border px-4 text-sm font-semibold">Keep website cart</button>
  </div>
 </section>
}
