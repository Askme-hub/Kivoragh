// Preview estimates only. The website's authoritative checkout still creates orders,
// checks eligibility and recomputes every total. No checkout mutations live here.
import type { Product } from "../catalog/pricing";
import type { CartLine } from "../shopping/model";
import { confirmedSubtotal } from "../shopping/model";
import { addressDraft, addressValues, GHANA_REGIONS } from "../account/address-model";
import type { Address } from "../account/model";

const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export type Seller = {user_id:string;shop_name:string;door_delivery_fee:number|null;pickup_enabled:boolean;pickup_station:string|null;pickup_region:string|null;pickup_fee:number|null};
export type Rate = {seller_id:string;region:string;delivery_enabled:boolean;delivery_fee:number;delivery_days:number;cod_enabled:boolean};
export type Zone = {fee:number;regions:string[]};
export type DeliveryData = {seller:Seller;rates:Rate[];zones:Zone[]};
export type Quote = {kind:"ready";fee:number;date:string|null}|{kind:"unavailable";message:string};
const unavailable=(message:string):Quote=>({kind:"unavailable",message});
const regionValid=(v:string)=>GHANA_REGIONS.some(r=>r===v);
const moneyValid=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=10000&&Math.abs(Math.round(v*100)-v*100)<1e-7;
const validText=(v:unknown):v is string=>typeof v==="string"&&v.trim().length>0;

export function checkoutCart(lines:CartLine[], live:ReadonlyMap<string,Product>, confirmed:boolean,userId:string,now:number) {
  const fail=(reason:string)=>({ok:false as const,reason});
  if(!lines.length)return fail("Your cart is empty.");
  const subtotal=confirmedSubtotal(lines,live,confirmed,now);
  if(subtotal===null)return fail("Confirm current prices and stock in your cart.");
  const items=lines.map(line=>({product:live.get(line.product.id)!,qty:line.qty}));
  if(items.some(l=>!l.product.sellerId||!UUID.test(l.product.sellerId)))return fail("Some seller details could not be verified.");
  const sellers=new Set(items.map(l=>l.product.sellerId!));
  if(sellers.has(userId))return fail("Remove items from your own shop before checking out.");
  if(sellers.size!==1)return fail("Check out with one seller at a time. Review your cart.");
  return {ok:true as const,subtotal,items,sellerId:items[0].product.sellerId!};
}

export function usableAddress(address:Address,userId:string):boolean {
  if(address.user_id!==userId||address.delivery_type!=="door"||!UUID.test(address.id))return false;
  try { addressValues(addressDraft(address),address);return true; } catch {return false;}
}

// Exact fees for configured regional delivery. Legacy checkout uses the larger
// of the live zone and seller fee. Missing legacy data deliberately yields no estimate.
export function quoteDoor(data:DeliveryData,region:string,now:number):Quote {
  if(!regionValid(region))return unavailable("Choose a valid Ghana delivery address.");
  if(data.rates.length){
    if(data.rates.some(r=>r.seller_id!==data.seller.user_id||!regionValid(r.region))||new Set(data.rates.map(r=>r.region)).size!==data.rates.length)return unavailable("Delivery rates could not be verified.");
    const rate=data.rates.find(r=>r.region===region);
    if(!rate||rate.delivery_enabled===false)return unavailable("This seller does not deliver to your selected region.");
    if(rate.delivery_enabled!==true||!moneyValid(rate.delivery_fee)||!Number.isInteger(rate.delivery_days)||rate.delivery_days<1||rate.delivery_days>60||typeof rate.cod_enabled!=="boolean"||!Number.isFinite(now))return unavailable("Delivery rates could not be verified.");
    const d=new Date(now);
    const date=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()+rate.delivery_days)).toISOString().slice(0,10);
    return {kind:"ready",fee:rate.delivery_fee,date};
  }
  if(data.zones.some(z=>!Array.isArray(z.regions)||z.regions.some(r=>typeof r!=="string")))return unavailable("Delivery zones could not be verified.");
  const zone=data.zones.find(z=>z.regions.includes(region))??data.zones.find(z=>!z.regions.length);
  const fee=data.seller.door_delivery_fee??0;
  if(!zone||!moneyValid(zone.fee)||!moneyValid(fee))return unavailable("Delivery fee needs confirmation at final checkout.");
  return {kind:"ready",fee:Math.max(zone.fee,fee),date:null};
}
export function quotePickup(data:DeliveryData):Quote {
  const s=data.seller;
  if(s.pickup_enabled!==true||!validText(s.pickup_station))return unavailable("This seller does not offer shop pickup.");
  const fee=s.pickup_fee??10; // same null default as the existing server handler
  if(!moneyValid(fee))return unavailable("Shop pickup fee could not be verified.");
  return {kind:"ready",fee,date:null};
}
export function estimatedTotal(subtotal:number,fee:number):number|null {
  const cents=Math.round(subtotal*100)+Math.round(fee*100);
  return moneyValid(fee)&&Number.isFinite(subtotal)&&subtotal>=0&&Number.isSafeInteger(cents)?cents/100:null;
}
