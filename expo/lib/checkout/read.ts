import {BACKEND_PUBLIC_KEY,BACKEND_URL} from "../config";
import {isProductId} from "../catalog/queries";
import type {DeliveryData,Seller,Rate,Zone} from "./model";

type Session={user:{id:string};access_token:string};
type Classification={id:string;seller_id:string;product_type:string};
type Result<T>={rows:T[];total:number};
const TIMEOUT_MS=15_000;
// PostgREST may serialize numeric values as decimals or strings. Accept only
// explicit numeric values, never turn a missing/invalid value into a free fee.
const numeric=(v:unknown):number=>typeof v==="number"?v:typeof v==="string"&&/^\d+(?:\.\d+)?$/.test(v)?Number(v):NaN;
const nullableMoney=(v:unknown):number|null=>v===null?null:numeric(v);

export class CheckoutDeliveryError extends Error {
  constructor(message:string){super(message);this.name="CheckoutDeliveryError";}
}
export function checkoutDeliveryMessage(error:unknown):string{
  return error instanceof CheckoutDeliveryError?error.message:"Could not confirm seller delivery options. Refresh checkout to try again.";
}

// Seller delivery fields are restricted to authenticated users by the database.
// Do not use the anonymous catalogue client for these reads. Keep the access
// token on the same trusted Cloud origin, and only request checkout fields.
export async function readCheckoutDelivery(userId:string,session:Session|null,sellerId:string,productIds:string[],signal?:AbortSignal,fetcher:typeof fetch=fetch):Promise<DeliveryData>{
  const ids=[...new Set(productIds)].sort();
  if(!isProductId(userId)||!session||session.user.id!==userId||!session.access_token||session.access_token===BACKEND_PUBLIC_KEY)throw new CheckoutDeliveryError("Sign in again to confirm seller delivery.");
  if(!isProductId(sellerId)||sellerId===userId||!ids.length||ids.length>100||!ids.every(isProductId))throw new CheckoutDeliveryError("Review products from one other seller.");
  const controller=new AbortController();
  let rejectAbort:(reason:unknown)=>void=()=>{};
  const deadline=new Promise<never>((_,reject)=>{rejectAbort=reject;});
  const abort=(message:string)=>{controller.abort();rejectAbort(new CheckoutDeliveryError(message));};
  const onAbort=()=>abort("Checkout refresh was cancelled.");
  if(signal?.aborted)throw new CheckoutDeliveryError("Checkout refresh was cancelled.");
  signal?.addEventListener("abort",onAbort,{once:true});
  const timer=setTimeout(()=>abort("Seller delivery check timed out. Tap Refresh checkout to retry."),TIMEOUT_MS);
  try{
    const get=async<T>(table:string,query:string,label:string):Promise<Result<T>>=>{
      const response=await fetcher(BACKEND_URL+"/rest/v1/"+table+"?"+query,{
        method:"GET",headers:{apikey:BACKEND_PUBLIC_KEY,Authorization:"Bearer "+session.access_token,Accept:"application/json",Prefer:"count=exact"},signal:controller.signal,
      });
      if(!response.ok){
        if(response.status===401||response.status===403)throw new CheckoutDeliveryError("Could not access "+label+" with your signed-in account. Refresh checkout or sign in again.");
        throw new CheckoutDeliveryError("Could not load "+label+" ("+response.status+"). Refresh checkout to try again.");
      }
      const rows:unknown=await response.json();
      const range=response.headers.get("content-range");
      const count=range?Number(range.split("/")[1]):NaN;
      if(!Array.isArray(rows)||!Number.isSafeInteger(count)||count!==rows.length)throw new CheckoutDeliveryError("Incomplete "+label+". Refresh checkout to try again.");
      return {rows:rows as T[],total:count};
    };
    const sellerFilter=encodeURIComponent("eq."+sellerId);
    const work=Promise.all([
      get<Seller>("seller_profiles","select=user_id,shop_name,door_delivery_fee,pickup_enabled,pickup_station,pickup_region,pickup_fee&user_id="+sellerFilter+"&status=eq.approved&limit=2","seller delivery settings"),
      get<Rate>("seller_regional_delivery","select=seller_id,region,delivery_enabled,delivery_fee,delivery_days,cod_enabled&seller_id="+sellerFilter+"&limit=17","regional delivery rates"),
      get<Classification>("storefront_product_prices","select=id,seller_id,product_type&approval_status=eq.approved&id="+encodeURIComponent("in.("+ids.join(",")+")")+"&limit="+(ids.length+1),"product classification"),
      get<Zone>("delivery_zones","select=fee,regions&order=sort.asc&limit=200","delivery zones"),
    ]);
    const [seller,rates,classification,zones]=await Promise.race([work,deadline]);
    if(seller.rows.length!==1||seller.rows[0]?.user_id!==sellerId||typeof seller.rows[0]?.shop_name!=="string"||!seller.rows[0].shop_name.trim())throw new CheckoutDeliveryError("The seller's approved delivery settings could not be confirmed.");
    if(rates.rows.length>16||rates.rows.some(r=>!r||r.seller_id!==sellerId))throw new CheckoutDeliveryError("Regional delivery settings could not be verified.");
    if(classification.rows.length!==ids.length||new Set(classification.rows.map(r=>r?.id)).size!==ids.length||classification.rows.some(r=>!r||!ids.includes(r.id)||r.seller_id!==sellerId||r.product_type!=="marketplace"))throw new CheckoutDeliveryError("Product or seller changed. Return to the cart and refresh it.");
    if(zones.rows.some(z=>!z||!Array.isArray(z.regions)))throw new CheckoutDeliveryError("Delivery zones could not be verified.");
    const s=seller.rows[0];
    return {
      seller:{...s,door_delivery_fee:nullableMoney(s.door_delivery_fee),pickup_fee:nullableMoney(s.pickup_fee)},
      rates:rates.rows.map(r=>({...r,delivery_fee:numeric(r.delivery_fee),delivery_days:numeric(r.delivery_days)})),
      zones:zones.rows.map(z=>({...z,fee:numeric(z.fee)})),
    };
  }catch(error){
    if(error instanceof CheckoutDeliveryError)throw error;
    if(controller.signal.aborted)throw new CheckoutDeliveryError("Seller delivery check was interrupted. Refresh checkout to try again.");
    throw new CheckoutDeliveryError("Could not connect to seller delivery settings. Refresh checkout to try again.");
  }finally{
    clearTimeout(timer);
    signal?.removeEventListener("abort",onAbort);
    // Stop any remaining requests if one of the parallel checks failed.
    controller.abort();
  }
}
