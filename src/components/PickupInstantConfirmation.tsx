import {useState,useRef} from "react";
import {useQuery} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {supabase} from "@/integrations/supabase/client";
type Price={parcel_size:string;product_subtotal:number;handling_fee:number;transport_fee:number;delivery_total:number;total:number;item_prices:{product_id:string;qty:number;price:number}[];bundle_id:string|null};
type Saved={id:string;expires_at:string;price:Price};
type Item={product_id:string;qty:number};
async function rpc(name:string,args:Record<string,unknown>){const {data,error}=await(supabase as any).rpc(name,args);if(error)throw Error(error.message);return data;}
function validPrice(p:any):p is Price{return !!p&&["small","medium","large"].includes(p.parcel_size)&&Array.isArray(p.item_prices)&&["product_subtotal","handling_fee","transport_fee","delivery_total","total"].every(k=>typeof p[k]==="number"&&Number.isFinite(p[k])&&p[k]>=0);}
function validSaved(q:any):q is Saved{return !!q&&typeof q.id==="string"&&Number.isFinite(Date.parse(q.expires_at))&&validPrice(q.price);}
export function PickupInstantConfirmation({accountId,stationId,addressId,items,price,disabled,onBusyChange,selectedQuoteId,onSelectQuote}:{accountId:string;stationId:string;addressId:string;items:Item[];price:Price;disabled:boolean;onBusyChange:(busy:boolean)=>void;selectedQuoteId?:string;onSelectQuote?:(id:string)=>void}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 const q=useQuery({queryKey:["pickup-instant-confirmed",accountId,stationId,addressId,JSON.stringify(items)],retry:false,refetchInterval:15000,queryFn:async()=>{
 const d=await rpc("pickup_instant_quote_workspace_v2",{_station_id:stationId,_address_id:addressId,_items:items});
 if(typeof d?.enabled!=="boolean"||(d.quote!=null&&!validSaved(d.quote)))throw Error("Invalid quotation workspace");
 return d as {enabled:boolean;quote:Saved|null};
 }});
 const saved=q.isSuccess?q.data.quote:null;
 const matches=!!saved&&Date.parse(saved.expires_at)>Date.now()&&price.parcel_size===saved.price.parcel_size&&price.bundle_id===saved.price.bundle_id&&(["product_subtotal","handling_fee","transport_fee","delivery_total","total"] as const).every(k=>price[k]===saved.price[k])&&price.item_prices.length===saved.price.item_prices.length&&price.item_prices.every((i,n)=>{const j=saved.price.item_prices[n];return !!j&&i.product_id===j.product_id&&i.qty===j.qty&&i.price===j.price;});
 async function accept(){
 if(lock.current||disabled||!q.isSuccess||!q.data.enabled||q.isFetching||matches)return;
 lock.current=true;setBusy(true);onBusyChange(true);setMessage("");
 try{const d=await rpc("pickup_confirm_instant_quote_v2",{_station_id:stationId,_address_id:addressId,_items:items,_expected:price});
 if(!validSaved(d))throw Error("Unconfirmed quotation");
 setMessage("Instant quotation recorded. No payment or order has been created.");await q.refetch();}
 catch(e){setMessage(e instanceof Error&&e.message==="Price changed; refresh and review"?"The price changed. Refresh pricing before confirming again.":"Unable to confirm quotation. Refresh the price and quotation status before retrying.");await q.refetch();}
 finally{lock.current=false;setBusy(false);onBusyChange(false);}
 }
 return <div className="space-y-2 border-t border-border pt-2">
 {q.isPending?<p className="text-xs">Checking confirmation availability…</p>:q.isError?<p className="text-xs">Instant confirmation unavailable. Manual quotation remains available.</p>:q.data?.enabled?<>{matches?<div role="status" className="rounded-lg border border-border bg-card p-3 text-sm"><p className="font-semibold text-primary">Instant quotation confirmed</p><p>GH₵ {saved!.price.total.toFixed(2)} · valid until {new Date(saved!.expires_at).toLocaleString("en-GH",{timeZone:"Africa/Accra"})}</p><p className="text-xs text-muted-foreground">Review this confirmed quotation before preparing checkout. Payment availability is checked separately.</p>{onSelectQuote&&<Button type="button" variant={selectedQuoteId===("instant:"+saved!.id)?"default":"outline"} disabled={disabled||busy||q.isFetching} onClick={()=>onSelectQuote(selectedQuoteId===("instant:"+saved!.id)?"":"instant:"+saved!.id)}>{selectedQuoteId===("instant:"+saved!.id)?"Selected for combined review":"Use instant quotation"}</Button>}</div>:<Button type="button" className="min-h-11 w-full" disabled={disabled||busy||q.isFetching} onClick={accept}>{busy?"Confirming…":"Confirm instant quotation"}</Button>}</>:<p className="text-xs">Price preview only. Instant quotation confirmation is disabled.</p>}
 {message&&<p role="status" className="text-xs">{message}</p>}
 </div>;
}
