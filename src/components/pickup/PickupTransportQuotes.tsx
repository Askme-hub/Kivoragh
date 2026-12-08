import { useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { PickupCodPreparation, type CodPlanWorkspace } from "./PickupCodPreparation";
import { PartnerPickupPaymentForm } from "./PartnerPickupPayment";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ClipboardList, Clock3, MapPin, Package, RefreshCw, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pickupDb, pickupError, feeText } from "./ApprovedStationTools";

type QuoteItem={product_id:string;qty:number;name?:string};
type Station={station_id:string;station_code:string;station_name:string;town:string;region:string;address:string;small_fee:number;medium_fee:number;large_fee:number};
type Quote={id:string;items:QuoteItem[];station_name:string;station_code:string;station_town:string;station_region:string;seller_shop_name:string|null;status:"requested"|"quoted"|"declined"|"cancelled"|"expired"|"ordered";order_id?:string|null;created_at:string;request_expires_at:string;quote_expires_at:string|null;parcel_size:string|null;handling_fee:number|null;transport_fee:number|null;delivery_total:number|null;carrier_name:string|null;carrier_reference:string|null};
type Options={enabled:boolean;stations:Station[]};
type Workspace={enabled:boolean;quotes:Quote[]};
const panel="min-w-0 rounded-2xl border border-border bg-card p-4";
const field="mt-1 min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2 text-sm";
const pageSize=25;
const date=(s:string)=>new Date(s).toLocaleString("en-GH");
function useQuoteWorkspace(userId:string,side:"seller"|"customer",page:number){
  return useQuery({queryKey:["pickup-transport-quotes",userId,side,page],queryFn:async()=>{
    const r=await pickupDb.rpc("pickup_transport_quote_workspace",{_side:side,_offset:page*pageSize});
    if(r.error)throw r.error;
    if(typeof r.data?.enabled!=="boolean"||!Array.isArray(r.data.quotes))throw Error("Invalid quotation response");
    return r.data as Workspace;
  },refetchInterval:20000,refetchOnWindowFocus:"always"});
}
type CheckoutReview={enabled:boolean;already_prepared:boolean;order_id?:string;station_name?:string;station_address?:string;station_town?:string;station_region?:string;product_subtotal?:number;handling_fee?:number;transport_fee?:number;total?:number;items?:Array<{product_id:string;name:string;price:number;qty:number}>};
function QuoteCheckoutReview({quoteId,userId,allowPayment}:{quoteId:string;userId:string;allowPayment:boolean}){
  const [open,setOpen]=useState(false);
  const review=useQuery({queryKey:["pickup-quote-checkout-review",userId,quoteId],enabled:open,staleTime:0,refetchOnWindowFocus:"always",retry:false,queryFn:async()=>{
    const r=await pickupDb.rpc("pickup_review_quote_checkout",{_quote_id:quoteId});
    if(r.error)throw r.error;
    if(typeof r.data?.already_prepared!=="boolean"||typeof r.data?.enabled!=="boolean")throw Error("Invalid checkout review");
    if(r.data.already_prepared){if(typeof r.data.order_id!=="string")throw Error("Invalid order reference");}
    else if(!Array.isArray(r.data.items)||!Number.isFinite(Number(r.data.total)))throw Error("Invalid checkout total");
    return r.data as CheckoutReview;
  }});
  const cod=useQuery({queryKey:["pickup-cod-plan",userId,quoteId],enabled:open&&allowPayment,staleTime:0,refetchInterval:open&&allowPayment?15000:false,refetchOnWindowFocus:"always",retry:false,queryFn:async()=>{
    const r=await pickupDb.rpc("pickup_customer_cod_plan",{_quote_id:quoteId});
    if(r.error)throw r.error;
    if(typeof r.data?.preparation_enabled!=="boolean"||r.data.checkout_enabled!==false)throw Error("Invalid COD preparation response");
    return r.data as CodPlanWorkspace;
  }});
  const codActive=cod.data?.plan?.status==="prepared";
  return <div className="space-y-3"><Button type="button" variant="outline" onClick={()=>setOpen(v=>!v)}>{open?"Hide checkout review":"Review full order total"}</Button>
    {open&&(review.isPending?<div role="status" className="h-24 animate-pulse rounded-xl bg-muted" aria-label="Checking current prices"/>:review.isError?<div role="alert" className="rounded-xl border border-border p-3 text-sm"><p>{pickupError(review.error)}</p><Button type="button" variant="outline" className="mt-2" onClick={()=>void review.refetch()}>Refresh review</Button></div>:review.data.already_prepared?<p className="rounded-xl bg-muted p-3 text-sm">An order has already been prepared. <Link to="/orders/$id" params={{id:review.data.order_id!}} className="font-semibold text-primary">Open order and payment recovery</Link>.</p>:<section className="space-y-3 rounded-xl border border-border p-3">
      <div className="flex items-start justify-between gap-2"><div><h4 className="font-bold">Checkout review</h4><p className="text-xs text-muted-foreground">Current server-calculated prices</p></div><Button type="button" variant="outline" size="icon" aria-label="Refresh current prices" onClick={()=>void review.refetch()}><RefreshCw size={16} className={review.isFetching?"animate-spin":""}/></Button></div>
      <p className="break-words text-xs text-muted-foreground">{review.data.station_name} · {review.data.station_address}, {review.data.station_town}, {review.data.station_region}</p>
      <ul className="space-y-2 text-sm">{review.data.items?.map(item=><li key={item.product_id} className="flex justify-between gap-3"><span className="min-w-0 break-words">{item.name} × {item.qty}</span><span className="shrink-0">{feeText(Number(item.price)*item.qty)}</span></li>)}</ul>
      <div className="space-y-1 border-t border-border pt-2 text-sm"><div className="flex justify-between gap-2"><span>Products</span><span>{feeText(review.data.product_subtotal??0)}</span></div><div className="flex justify-between gap-2"><span>Transport</span><span>{feeText(review.data.transport_fee??0)}</span></div><div className="flex justify-between gap-2"><span>Station handling</span><span>{feeText(review.data.handling_fee??0)}</span></div><div className="flex justify-between gap-2 border-t border-border pt-2 font-bold"><span>Total</span><span>{feeText(review.data.total??0)}</span></div></div>
      <p className="text-xs text-muted-foreground">Prices are rechecked before order preparation. No coupon, store credit or COD in this initial pathway.</p>
      {allowPayment&&cod.isSuccess&&review.data.items&&<PickupCodPreparation key={userId+":"+quoteId} quoteId={quoteId} items={review.data.items} workspace={cod.data} onRefresh={()=>cod.refetch()}/>}
      {allowPayment&&cod.isError&&<p className="text-xs text-muted-foreground">Unable to check COD preparation. <button type="button" className="font-semibold text-primary" onClick={()=>void cod.refetch()}>Retry</button></p>}
      {review.data.enabled?(allowPayment&&codActive?<p className="rounded-xl bg-muted p-3 text-sm">Cancel or allow the COD preparation to expire before starting prepaid checkout.</p>:allowPayment&&(!cod.isSuccess||cod.isFetching)?<p className="text-xs text-muted-foreground">Checking COD preparation before allowing prepaid checkout.</p>:allowPayment&&review.data.items&&review.data.total!==undefined?<PartnerPickupPaymentForm key={quoteId} quoteId={quoteId} userId={userId} total={Number(review.data.total)} items={review.data.items} disabled={review.isFetching} onRefresh={()=>review.refetch()}/>:<Link to="/account" className="block rounded-xl border border-border p-3 text-sm font-semibold text-primary">Continue in My Account → Pickup quotations</Link>):<p className="rounded-xl bg-muted p-3 text-sm">Partner payment is not enabled yet.</p>}
    </section>)}
  </div>;
}
function QuoteCard({q,side,enabled,userId,allowPayment,onRefresh}:{q:Quote;side:"customer"|"seller";enabled:boolean;userId:string;allowPayment:boolean;onRefresh:()=>Promise<unknown>}){
  const [size,setSize]=useState("medium");const [cost,setCost]=useState("");const [carrier,setCarrier]=useState("");const [reference,setReference]=useState("");
  const [editing,setEditing]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
  const lock=useRef(false);
  const amount=Number(cost);
  const valid=cost.trim()!==""&&Number.isFinite(amount)&&amount>=0&&amount<=10000&&Math.abs(amount*100-Math.round(amount*100))<0.00001&&carrier.trim().length>=2&&reference.trim().length>=1;
  async function answer(decision:"quote"|"decline"){
    if(side!=="seller"||!enabled||lock.current||q.status!=="requested"||(decision==="quote"&&!valid))return;
    if(!window.confirm(decision==="quote"?"Send this transport quotation? The handling fee is calculated from the accepted partnership.":"Decline this quotation request?"))return;
    lock.current=true;setBusy(true);setError("");
    try{const r=await pickupDb.rpc("pickup_answer_transport_quote",{_quote_id:q.id,_decision:decision,_parcel_size:decision==="quote"?size:null,_transport_fee:decision==="quote"?amount:null,_carrier_name:decision==="quote"?carrier.trim():null,_carrier_reference:decision==="quote"?reference.trim():null});if(r.error)throw r.error;if(r.data!==(decision==="quote"?"quoted":"declined"))throw Error("Quotation response not confirmed");setEditing(false);await onRefresh();}
    catch(e){setError(pickupError(e));}finally{lock.current=false;setBusy(false);}
  }
  async function cancel(){
    if(side!=="customer"||lock.current||!["requested","quoted"].includes(q.status)||!window.confirm("Cancel this quotation? No order or payment has been made."))return;
    lock.current=true;setBusy(true);setError("");
    try{const r=await pickupDb.rpc("pickup_cancel_transport_quote",{_quote_id:q.id});if(r.error)throw r.error;if(r.data!=="cancelled")throw Error("Cancellation not confirmed");await onRefresh();}
    catch(e){setError(pickupError(e));}finally{lock.current=false;setBusy(false);}
  }
  return <article className={panel+" space-y-3"}>
    <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="text-xs text-muted-foreground">{q.station_code}</p><h3 className="break-words font-bold">{q.station_name}</h3><p className="text-xs text-muted-foreground">{q.station_town}, {q.station_region}{side==="customer"&&q.seller_shop_name?" · "+q.seller_shop_name:""}</p></div><span className="rounded-lg bg-muted px-2.5 py-1 text-xs font-semibold capitalize">{q.status}</span></div>
    <div className="rounded-xl bg-muted/40 p-3"><p className="text-xs font-semibold">Requested items</p><ul className="mt-1 space-y-1 text-sm">{q.items.map(i=><li key={i.product_id} className="flex justify-between gap-2"><span className="min-w-0 break-words">{i.name??"Product"}</span><span className="shrink-0">× {i.qty}</span></li>)}</ul></div>
    {q.delivery_total!==null&&<div className="space-y-1 text-sm"><p className="capitalize text-xs text-muted-foreground">{q.parcel_size} parcel · {q.carrier_name}</p><div className="flex justify-between gap-2"><span>Transport</span><span>{feeText(q.transport_fee??0)}</span></div><div className="flex justify-between gap-2"><span>Station handling</span><span>{feeText(q.handling_fee??0)}</span></div><div className="flex justify-between gap-2 border-t border-border pt-2 font-bold"><span>Quoted delivery charge</span><span>{feeText(q.delivery_total)}</span></div><p className="text-xs text-muted-foreground">Excludes products, discounts and other checkout adjustments. Transport cost is seller-declared.</p>{side==="seller"&&q.carrier_reference&&<p className="break-words text-xs text-muted-foreground">Carrier reference: {q.carrier_reference}</p>}</div>}
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><Clock3 size={14} className="shrink-0"/>{q.status==="requested"?"Request expires "+date(q.request_expires_at):q.quote_expires_at?"Quote expiry "+date(q.quote_expires_at):"Requested "+date(q.created_at)}</p>
    {side==="seller"&&q.status==="requested"&&enabled&&<>{editing?<form className="space-y-3 rounded-xl border border-border p-3" onSubmit={(e:FormEvent)=>{e.preventDefault();void answer("quote");}}>
      <label className="block text-xs font-semibold">Parcel size<select className={field} value={size} onChange={e=>setSize(e.target.value)}><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select></label>
      <label className="block text-xs font-semibold">Actual carrier charge (GH₵)<input className={field} type="number" inputMode="decimal" min="0" max="10000" step="0.01" required value={cost} onChange={e=>setCost(e.target.value)}/></label>
      <label className="block text-xs font-semibold">Carrier name<input className={field} maxLength={100} required value={carrier} onChange={e=>setCarrier(e.target.value)}/></label>
      <label className="block text-xs font-semibold">Carrier quote reference<input className={field} maxLength={100} required value={reference} onChange={e=>setReference(e.target.value)}/></label>
      <p className="text-xs text-muted-foreground">No transport markup. Enter the cost the customer will pay; zero is allowed when the seller covers transport. Kivora adds the accepted station handling fee automatically.</p>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={!valid||busy}>{busy?"Sending…":"Send quotation"}</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>setEditing(false)}>Back</Button></div>
    </form>:<div className="flex flex-wrap gap-2"><Button type="button" disabled={busy} onClick={()=>setEditing(true)}>Prepare quotation</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>void answer("decline")}>Decline</Button></div>}</>}
    {side==="customer"&&q.status==="quoted"&&<QuoteCheckoutReview key={userId+":"+q.id} quoteId={q.id} userId={userId} allowPayment={allowPayment}/>}
    {side==="customer"&&q.status==="ordered"&&q.order_id&&<Link to="/orders/$id" params={{id:q.order_id}} className="block rounded-xl border border-border p-3 text-sm font-semibold text-primary">View order and payment status</Link>}
    {side==="customer"&&["requested","quoted"].includes(q.status)&&<><p className="text-xs text-muted-foreground">{q.status==="requested"?"Awaiting seller quotation.":"Review the current order total before starting payment."}</p><Button type="button" variant="outline" disabled={busy} onClick={()=>void cancel()}>Cancel quotation</Button></>}
    {error&&<p role="alert" className="break-words text-sm text-destructive">{error}</p>}
  </article>;
}
export function PickupTransportQuotes({userId,side,allowPayment=true}:{userId:string;side:"customer"|"seller";allowPayment?:boolean}){
  const qc=useQueryClient();const [page,setPage]=useState(0);
  const q=useQuoteWorkspace(userId,side,page);
  const refresh=()=>qc.invalidateQueries({queryKey:["pickup-transport-quotes",userId,side]});
  return <section className="min-w-0 space-y-3"><div className="flex items-center justify-between gap-2"><div><h2 className="font-display text-lg font-bold">{side==="seller"?"Transport quotations":"Your pickup quotations"}</h2><p className="text-xs text-muted-foreground">Review transport requests and quoted delivery costs.</p></div><Button type="button" variant="outline" size="icon" aria-label="Refresh quotations" onClick={()=>void q.refetch()}><RefreshCw size={16} className={q.isFetching?"animate-spin":""}/></Button></div>
    {q.isPending?<div className="h-32 animate-pulse rounded-xl bg-muted" role="status" aria-label="Loading quotations"/>:q.isError?<div role="alert" className={panel}><AlertCircle size={18}/><p className="my-2 text-sm">Could not load quotations.</p><Button type="button" variant="outline" onClick={()=>void q.refetch()}>Retry</Button></div>:<>{!q.data.enabled&&<p className={panel+" text-sm text-muted-foreground"}>Partner pickup quotations are not enabled yet.</p>}{q.data.quotes.length===0?<div className={panel+" text-center"}><ClipboardList size={28} className="mx-auto text-muted-foreground"/><p className="mt-2 font-semibold">No quotations yet</p></div>:<div className="grid gap-3 xl:grid-cols-2">{q.data.quotes.map(row=><QuoteCard key={userId+":"+row.id} q={row} side={side} userId={userId} allowPayment={allowPayment} enabled={q.isSuccess&&q.data.enabled} onRefresh={refresh}/>)}</div>}
    <div className="flex items-center justify-between"><Button type="button" variant="outline" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-xs">Page {page+1}</span><Button type="button" variant="outline" disabled={q.data.quotes.length<pageSize||page*pageSize>=10000} onClick={()=>setPage(p=>p+1)}>Next</Button></div></>}
  </section>;
}
export function CheckoutPickupQuotes({userId,items}:{userId:string;items:QuoteItem[]}){
  const qc=useQueryClient();const [expanded,setExpanded]=useState(false);const [selected,setSelected]=useState("");const [busy,setBusy]=useState(false);const [notice,setNotice]=useState("");const [error,setError]=useState("");
  const lock=useRef(false);
  const cart=items.map(({product_id,qty})=>({product_id,qty})).sort((a,b)=>a.product_id.localeCompare(b.product_id));
  const q=useQuery({queryKey:["pickup-quote-options",userId,cart],queryFn:async()=>{
    const r=await pickupDb.rpc("pickup_quote_options",{_items:cart});if(r.error)throw r.error;
    if(typeof r.data?.enabled!=="boolean"||!Array.isArray(r.data.stations))throw Error("Invalid station response");
    return r.data as Options;
  },refetchInterval:30000,refetchOnWindowFocus:"always",retry:false});
  const station=q.data?.stations.find(s=>s.station_id===selected);
  async function request(){
    if(!q.isSuccess||!q.data.enabled||!station||lock.current)return;
    if(!window.confirm("Request a delivery quotation for these cart items? This does not place an order or charge you."))return;
    lock.current=true;setBusy(true);setError("");setNotice("");
    try{const r=await pickupDb.rpc("pickup_request_transport_quote",{_station_id:station.station_id,_items:cart});if(r.error)throw r.error;if(typeof r.data!=="string")throw Error("Quotation request not confirmed");setNotice("Quotation requested. Check your quotations below or in your account.");await qc.invalidateQueries({queryKey:["pickup-transport-quotes",userId,"customer"]});}
    catch(e){setError(pickupError(e));}finally{lock.current=false;setBusy(false);}
  }
  if(!q.isSuccess||!q.data.enabled)return null;
  return <section className={panel+" space-y-3"}><button type="button" className="flex w-full items-center gap-3 text-left" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}><Truck className="shrink-0 text-primary" size={24}/><span className="min-w-0 flex-1"><span className="block font-semibold">Kivora partner pickup quotations</span><span className="block text-xs text-muted-foreground">Request a price for delivery to an approved partner station.</span></span><span className="text-xs font-bold text-primary">{expanded?"Hide":"Explore"}</span></button>
    {expanded&&<><p className="rounded-xl bg-muted/50 p-3 text-sm">This is a separate quotation request, not a checkout delivery selection. Your current delivery choice and payable total do not change. No payment is taken.</p>
    {!q.data.stations.length?<p className="text-sm text-muted-foreground">No active pickup partners are available for this cart.</p>:<div className="space-y-2">{q.data.stations.map(s=><button type="button" key={s.station_id} disabled={busy} aria-pressed={selected===s.station_id} onClick={()=>setSelected(s.station_id)} className={"w-full min-w-0 rounded-xl border p-3 text-left "+(selected===s.station_id?"border-primary bg-primary/5":"border-border")}><p className="flex items-center gap-2 font-bold"><MapPin size={17} className="shrink-0 text-primary"/>{s.station_name}</p><p className="mt-1 break-words text-xs text-muted-foreground">{s.station_code} · {s.address}, {s.town}, {s.region}</p><p className="mt-2 text-xs">Handling: Small {feeText(s.small_fee)} · Medium {feeText(s.medium_fee)} · Large {feeText(s.large_fee)}</p><p className="mt-1 text-xs text-muted-foreground">Transport and final parcel size to be quoted.</p></button>)}</div>}
    <Button type="button" disabled={!station||busy} onClick={()=>void request()}><Package size={16}/>{busy?"Requesting…":"Request transport quotation"}</Button>
    {notice&&<p role="status" className="text-sm font-semibold text-primary">{notice}</p>}{error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    <PickupTransportQuotes userId={userId} side="customer" allowPayment={false}/>
    </>}
  </section>;
}
