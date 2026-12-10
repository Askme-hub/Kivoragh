import {InstantGroupPreparation} from "@/components/InstantPickupPayment";
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {supabase} from "@/integrations/supabase/client";
type Shop={seller_id:string;name:string;items:{product_id:string;qty:number}[];quote_id:string};
type Price={parcel_size:string;product_subtotal:number;handling_fee:number;transport_fee:number;total:number};
type Result={shops:{seller_id:string;quote_id:string;station_name:string;station_code:string;station_town:string;station_region:string;station_address:string;expires_at:string;price:Price}[];product_subtotal:number;handling_fee:number;transport_fee:number;total:number;expires_at:string;payment_enabled:false};
const money=(n:number)=>"GH₵ "+n.toFixed(2);
const finite=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
function amounts(p:Price){return !!p&&[p.product_subtotal,p.handling_fee,p.transport_fee,p.total].every(finite)&&Math.round(p.total*100)===Math.round((p.product_subtotal+p.handling_fee+p.transport_fee)*100);}
export function GroupedInstantPickupReview({shops,accountId,location}:{shops:Shop[];accountId:string;location:{addressId:string;region:string;town:string}}){
 const [opened,setOpened]=useState(false);
 const mixed=shops.some(s=>s.quote_id&&!s.quote_id.startsWith("instant:"));
 const ready=shops.length>=1&&shops.length<=10&&shops.every(s=>s.quote_id.startsWith("instant:")&&s.items.length>0)&&!mixed;
 const signature=JSON.stringify(shops.map(s=>[s.seller_id,s.quote_id,s.items]));
 const q=useQuery({queryKey:["grouped-instant-pickup-review",accountId,location.addressId,location.region,location.town,signature],enabled:opened&&ready,retry:false,refetchInterval:15000,queryFn:async()=>{
 const {data,error}=await(supabase as any).rpc("pickup_review_grouped_instant_quotes",{_address_id:location.addressId,_shops:shops.map(s=>({seller_id:s.seller_id,quote_id:s.quote_id.slice(8),items:s.items}))});
 if(error)throw Error(error.message);
 const d=data as Result;
 if(!d||d.payment_enabled!==false||!Array.isArray(d.shops)||d.shops.length!==shops.length||!Number.isFinite(Date.parse(d.expires_at))||![d.product_subtotal,d.handling_fee,d.transport_fee,d.total].every(finite)||Math.round(d.total*100)!==Math.round((d.product_subtotal+d.handling_fee+d.transport_fee)*100)||!d.shops.every(v=>v&&amounts(v.price)&&shops.some(s=>s.seller_id===v.seller_id&&s.quote_id==="instant:"+v.quote_id))||new Set(d.shops.map(v=>v.seller_id)).size!==shops.length)throw Error("Invalid combined review");
 for(const k of ["product_subtotal","handling_fee","transport_fee","total"] as const){if(Math.round(d[k]*100)!==d.shops.reduce((n,v)=>n+Math.round(v.price[k]*100),0))throw Error("Totals mismatch");}
 return d;
 }});
 const r=q.isSuccess?q.data:null;
 const expired=!!r&&Date.parse(r.expires_at)<=Date.now();
 return <section className="mt-3 space-y-3 rounded-xl border border-primary/30 bg-card p-4">
 <h2 className="font-bold">{shops.length===1?"Instant pickup review":"Combined instant pickup review"}</h2><p className="text-xs text-muted-foreground">Choose a confirmed instant quotation for every shop. Each shop retains its own station and parcel. Review first, then prepare the master checkout when payment is available.</p>
 <p className="text-sm font-semibold">{shops.filter(s=>s.quote_id.startsWith("instant:")).length} of {shops.length} instant quotations selected</p>
 {mixed&&<p role="status" className="text-sm text-muted-foreground">Mixed manual and instant quotations are not supported in this review yet. Select all instant quotations, or use all manual quotations.</p>}
 {shops.length>10&&<p className="text-sm">Combined instant review supports up to 10 shops.</p>}
 <Button type="button" disabled={!ready||q.isFetching} onClick={()=>{if(opened)void q.refetch();else setOpened(true);}}>{q.isFetching?"Verifying prices…":shops.length===1?"Review instant total":"Review combined instant total"}</Button>
 {opened&&q.isError&&<p role="alert" className="text-sm text-destructive">Unable to verify the selected quotations. Check station eligibility, expiry and current prices, then reconfirm and retry.</p>}
 {opened&&ready&&r&&!expired&&<><div className="space-y-2">{r.shops.map(v=><article key={v.quote_id} className="space-y-1 rounded-lg border border-border p-3 text-sm"><p className="font-bold">{shops.find(s=>s.seller_id===v.seller_id)?.name??"Shop"}</p><p>{v.station_name} · {v.station_code}</p><p className="break-words text-xs text-muted-foreground">{v.station_address} · {v.station_town}, {v.station_region}</p><p className="capitalize text-xs">{v.price.parcel_size} sealed parcel</p><p className="text-xs">Handling {money(v.price.handling_fee)} · Transport {money(v.price.transport_fee)}</p><p className="font-semibold">Shop total: {money(v.price.total)}</p></article>)}</div>
 {([["Products",r.product_subtotal],["Station handling",r.handling_fee],["Transport",r.transport_fee],["Combined total",r.total]] as const).map(([label,value])=><div key={label} className="flex justify-between gap-2 text-sm font-semibold"><span>{label}</span><span>{money(value)}</span></div>)}
 <p className="text-xs text-muted-foreground">Earliest expiry: {new Date(r.expires_at).toLocaleString("en-GH",{timeZone:"Africa/Accra"})}. Price validity is checked again before order creation.</p><InstantGroupPreparation key={accountId+":"+location.addressId+":"+signature} accountId={accountId} addressId={location.addressId} shops={shops} total={r.total} expiresAt={r.expires_at} disabled={q.isFetching}/></>}
 {expired&&<p role="alert" className="text-sm">A quotation has expired. Confirm fresh prices before reviewing again.</p>}
 </section>;
}
