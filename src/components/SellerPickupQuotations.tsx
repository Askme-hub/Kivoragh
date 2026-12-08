import { useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Receipt, RefreshCw, MapPin, Clock, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Quote = { id:string; status:string; station_name:string; station_town:string; station_region:string; items:{product_id:string;name:string;qty:number}[]; request_expires_at:string; quote_expires_at?:string; handling_fee?:number; transport_fee?:number; delivery_total?:number; carrier_name?:string; order_id?:string };
const money=(n:number)=>"GH₵ "+Number(n).toFixed(2);
async function rpc(name:string,args:Record<string,unknown>){
 const {data,error}=await (supabase as any).rpc(name,args);
 if(error)throw new Error(error.message||"Quotation unavailable");
 return data;
}
function QuoteCard({quote,onChanged,enabled}:{quote:Quote;onChanged:()=>Promise<unknown>;enabled:boolean}){
 const [size,setSize]=useState("small"),[fee,setFee]=useState(""),[carrier,setCarrier]=useState(""),[reference,setReference]=useState("");
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 const valid=/^\d+(\.\d{1,2})?$/.test(fee)&&Number(fee)<=10000&&carrier.trim().length>=2&&carrier.trim().length<=100&&reference.trim().length>=1&&reference.trim().length<=100;
 const actionable=enabled&&quote.status==="requested"&&Date.parse(quote.request_expires_at)>Date.now();
 async function answer(decision:"quote"|"decline"){
  if(lock.current||!actionable||(decision==="quote"&&!valid))return;
  if(decision==="decline"&&!confirm("Decline this transport request?"))return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   await rpc("pickup_answer_transport_quote",{_quote_id:quote.id,_decision:decision,_parcel_size:decision==="quote"?size:null,_transport_fee:decision==="quote"?Number(fee):null,_carrier_name:decision==="quote"?carrier.trim():null,_carrier_reference:decision==="quote"?reference.trim():null});
   setMessage(decision==="quote"?"Quotation submitted.":"Request declined.");
   await onChanged();
  }catch(e){setMessage(e instanceof Error?e.message:"Could not submit quotation");}
  finally{lock.current=false;setBusy(false);}
 }
 return <article className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4">
  <div className="flex items-start gap-3"><MapPin size={20} className="shrink-0 text-primary"/><div className="min-w-0 flex-1"><h3 className="break-words text-sm font-bold">{quote.station_name}</h3><p className="text-xs text-muted-foreground">{quote.station_town}, {quote.station_region}</p></div><span className="rounded-md bg-muted px-2 py-1 text-xs font-semibold capitalize">{quote.status}</span></div>
  <div className="space-y-1 rounded-lg bg-muted/40 p-3">{quote.items.map(i=><div key={i.product_id} className="flex gap-2 text-xs"><span className="min-w-0 flex-1 break-words">{i.name}</span><span>× {i.qty}</span></div>)}</div>
  {quote.status==="requested"&&<p className="text-xs text-muted-foreground">Request expires {new Date(quote.request_expires_at).toLocaleString()}</p>}
  {actionable&&<div className="space-y-3">
   <label className="block text-xs font-medium">Parcel size<select value={size} onChange={e=>setSize(e.target.value)} disabled={busy} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm"><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select></label>
   <label className="block text-xs font-medium">Actual carrier transport cost (GH₵)<Input className="mt-1" inputMode="decimal" value={fee} disabled={busy} onChange={e=>setFee(e.target.value)} placeholder="0.00"/></label>
   <label className="block text-xs font-medium">Carrier name<Input className="mt-1" value={carrier} disabled={busy} maxLength={100} onChange={e=>setCarrier(e.target.value)} placeholder="Transport company"/></label>
   <label className="block text-xs font-medium">Carrier quote reference<Input className="mt-1" value={reference} disabled={busy} maxLength={100} onChange={e=>setReference(e.target.value)} placeholder="Verified carrier reference"/></label>
   <p className="text-xs text-muted-foreground">Station handling is calculated by the agreed partnership rates. Do not include it in the transport cost.</p>
   <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy||!valid} onClick={()=>answer("quote")}>{busy?"Submitting…":"Submit quotation"}</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>answer("decline")}>Decline</Button></div>
  </div>}
  {quote.status==="quoted"&&<div className="space-y-1 text-xs"><p>Handling: {money(quote.handling_fee??0)}</p><p>Transport: {money(quote.transport_fee??0)}</p><p className="font-bold">Delivery total: {money(quote.delivery_total??0)}</p>{quote.quote_expires_at&&<p>Expires {new Date(quote.quote_expires_at).toLocaleString()}</p>}</div>}
  {message&&<p role="status" className="text-xs">{message}</p>}
 </article>;
}
export function SellerPickupQuotations({userId}:{userId:string}){
 const [page,setPage]=useState(0);
 const q=useQuery({queryKey:["seller-pickup-quotations",userId,page],queryFn:async()=>await rpc("pickup_transport_quote_workspace",{_side:"seller",_offset:page*25}) as {enabled:boolean;quotes:Quote[]},retry:false,refetchInterval:30000});
 const rows=q.data?.quotes??[];
 return <section id="pickup-quotations" className="scroll-mt-24 space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
  <div className="flex flex-wrap items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><Receipt size={22}/></span><div className="min-w-0 flex-1"><h2 className="text-base font-bold">Pickup transport quotations</h2><p className="text-xs text-muted-foreground">Review customer requests and submit verified carrier prices.</p></div><Button type="button" variant="outline" size="sm" disabled={q.isFetching} onClick={()=>q.refetch()}><RefreshCw size={15} className={q.isFetching?"animate-spin":""}/> Refresh</Button></div>
  {q.isPending?<div role="status" className="h-20 animate-pulse rounded-lg bg-muted"/>:q.isError?<p className="text-sm text-destructive">Unable to load requests. Refresh to retry.</p>:!q.data?.enabled?<p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">Partner pickup quotations are currently disabled.</p>:null}
  {q.isSuccess&&q.data.enabled&&<div className="grid gap-2 sm:grid-cols-2"><div className="rounded-xl bg-muted/50 p-3"><Clock size={18} className="text-primary"/><p className="mt-1 text-xl font-bold">{rows.filter(x=>x.status==="requested").length}</p><p className="text-xs text-muted-foreground">Awaiting response · this page</p></div><div className="rounded-xl bg-muted/50 p-3"><CheckCircle2 size={18} className="text-primary"/><p className="mt-1 text-xl font-bold">{rows.filter(x=>x.status==="quoted").length}</p><p className="text-xs text-muted-foreground">Quoted · this page</p></div></div>}
  {q.isSuccess&&rows.length===0&&q.data.enabled&&<p className="py-5 text-center text-sm text-muted-foreground">No quotation requests on this page.</p>}
  <div className="grid min-w-0 gap-3 xl:grid-cols-2">{rows.map(row=><QuoteCard key={row.id} quote={row} enabled={q.data?.enabled===true&&!q.isError} onChanged={()=>q.refetch()}/>)}</div>
  {q.isSuccess&&(page>0||rows.length===25)&&<div className="flex items-center justify-between"><Button variant="outline" size="sm" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-xs">Page {page+1}</span><Button variant="outline" size="sm" disabled={rows.length<25||page>=400} onClick={()=>setPage(p=>p+1)}>Next</Button></div>}
 </section>;
}
