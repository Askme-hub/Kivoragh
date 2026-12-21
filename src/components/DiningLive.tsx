import {useEffect,useId,useRef,useState,type ReactNode} from "react";
import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {ShoppingBasket,Trash2} from "lucide-react";
import {toast} from "sonner";
import {supabase} from "@/integrations/supabase/client";
import type {Product} from "@/lib/store";
import {diningLiveAction} from "@/lib/dining-live.functions";
import {DiningGuestSms} from "@/components/DiningGuestSms";
import {diningOwnerSmsDrain} from "@/lib/dining-sms.functions";
import {DiningGuestKitchen} from "@/components/DineInKitchen";
const db=()=>supabase as any;
const btn="min-h-11 rounded-lg border border-border px-3 text-sm font-semibold disabled:opacity-50";
const primary="min-h-11 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50";
const field="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm";
const money=(value:number)=>"GH₵ "+Number(value).toFixed(2);
type Option={id:string;name:string;price_adjustment:number};
type Group={id:string;name:string;min_choices:number;max_choices:number;choices:Option[]};
type Line={product_id:string;qty:number;unit_price:number;choice_ids:string[]};
type CartLine=Line&{name:string;labels:string[]};
type TicketLine={product_id:string;name:string;qty:number;unit_price:number;options:{choice_name:string;group_name:string}[]};
type Ticket={id:string;visit_id:string;request_id?:string;table_label?:string;dining_category?:string;state:string;total:number;items:TicketLine[];created_at:string};
type Bill={visit_id:string;table_label:string;state:string;amount:number;order_ids:string[];momo_state?:string|null};
type Receipt={method:string;meal_total:number;provider_fee:number;total_paid:number;paid_at:string;reference:string};
type GuestState={visit_id:string;enabled:boolean;orders:Ticket[];bill:Bill|null;receipt:Receipt|null};
type DirectOwner={payments?:{reference:string;state:string;amount:number;label:string}[];enabled:boolean;requests:Array<Ticket&{customer_name:string;phone:string}>;contacts:Array<{prepaid?:boolean;order_id:string;name:string|null;phone:string|null}>};
type OwnerState={enabled:boolean;orders:Ticket[];bills:Bill[]};
type Pending={request:string;items:Line[]};
const label:Record<string,string>={received:"Received",accepted:"Accepted",preparing:"Preparing",ready:"Ready",served:"Served",cancelled:"Cancelled"};
const next:Record<string,string[]>={received:["accepted","cancelled"],accepted:["preparing","cancelled"],preparing:["ready"],ready:["served"]};

function TicketCard({ticket,controls}:{ticket:Ticket;controls?:ReactNode}){
 return <article className="space-y-2 rounded-xl border border-border bg-background p-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-bold">{ticket.table_label??"Order"} · {ticket.id.slice(0,8).toUpperCase()}</p>{ticket.dining_category?<p className="text-xs font-semibold text-primary">{ticket.dining_category}</p>:null}<p className="text-xs text-muted-foreground">{new Date(ticket.created_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</p></div><span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-bold text-primary">{label[ticket.state]??ticket.state}</span></div>
  {ticket.items.map((item,i)=><div key={item.product_id+":"+i} className="flex justify-between gap-3 text-sm"><div><p>{item.qty} × {item.name}</p>{item.options?.length?<p className="text-xs text-muted-foreground">{item.options.map(o=>o.choice_name).join(", ")}</p>:null}</div><span className="shrink-0 font-semibold">{money(item.unit_price*item.qty)}</span></div>)}
  <div className="flex justify-between border-t border-border pt-2 text-sm font-bold"><span>Subtotal</span><span>{money(ticket.total)}</span></div>
  {controls}
 </article>;
}


export function DiningGuestOrdering({slug,token,secret,products}:{slug:string;token:string;secret:string;products:Product[]}){
 const uid=useId();const args={_token:token,_slug:slug,_secret:secret};
 const q=useQuery({queryKey:["dine-in-live-guest",slug,token,uid],queryFn:async()=>{
  const {data,error}=await db().rpc("dine_in_live_guest_status",args);
  if(error)throw Error("Restaurant ordering unavailable");
  return data as GuestState|null;
 },retry:false,refetchInterval:10000});
 if(q.isLoading)return <p className="text-sm">Checking ordering availability…</p>;
 if(q.isError||!q.data||!q.data.visit_id)return <p className="text-sm">Ordering unavailable. Ask staff.</p>;
 if(!q.data.enabled&&!q.data.orders.length&&!q.data.bill)return <DiningGuestKitchen slug={slug} token={token} secret={secret} products={products}/>;
 return <><DiningGuestSms key={q.data.visit_id+":sms"} token={token} slug={slug} secret={secret}/><LiveCart key={q.data.visit_id} args={args} products={products} visit={q.data} refresh={()=>q.refetch()}/></>;
}
function LiveBill({visit,args,busy,refresh}:{visit:GuestState;args:{token:string;slug:string;secret:string};busy:boolean;refresh:()=>Promise<unknown>}){
 const action=useServerFn(diningLiveAction);const lock=useRef(false);const [working,setWorking]=useState(false);
 const bill=visit.bill;const receipt=visit.receipt;
 async function request(){
  if(lock.current||busy)return;
  if(!window.confirm("Request your final bill? You cannot add more orders after this."))return;
  lock.current=true;setWorking(true);
  try{const result=await action({data:{...args,action:"bill"}});if(!result.ok)toast.error("Bill unavailable. Ask staff or try again.");await refresh();}
  catch{toast.error("Connection interrupted. Refresh your bill before continuing.");}
  finally{lock.current=false;setWorking(false);}
 }
 if(receipt)return <section className="space-y-2 rounded-xl border border-border bg-background p-3"><h3 className="font-bold text-success-ink">Payment receipt</h3><p className="text-sm">{receipt.method==="cash_received"?"Cash":"Mobile Money"} · {new Date(receipt.paid_at).toLocaleString()}</p><p className="break-all text-xs">Reference: {receipt.reference}</p><div className="flex justify-between text-sm"><span>Meal total</span><strong>{money(receipt.meal_total)}</strong></div><div className="flex justify-between text-sm"><span>Provider fee</span><strong>{money(receipt.provider_fee)}</strong></div><div className="flex justify-between border-t border-border pt-2 font-bold"><span>Total paid</span><span>{money(receipt.total_paid)}</span></div><p className="text-xs">Save a screenshot for your records before ending your visit.</p></section>;
 if(bill)return <section className="rounded-lg border border-border p-3"><h3 className="font-bold">Final bill · {money(bill.amount)}</h3><p className="text-sm">{bill.state==="requested"?"Show this bill to staff to pay cash, or use Mobile Money if offered. Never pay twice.":"Payment recorded. Refresh for receipt."}</p></section>;
 const served=visit.orders.some(o=>o.state==="served"),open=visit.orders.some(o=>!["served","cancelled"].includes(o.state));
 return served?<div className="space-y-2"><button type="button" className={primary+" w-full"} disabled={busy||working||open} onClick={()=>void request()}>Request final bill</button>{open?<p className="text-xs">Wait until all orders are served or cancelled.</p>:null}</div>:null;
}
function LiveCart({args,products,visit,refresh}:{args:{_token:string;_slug:string;_secret:string};products:Product[];visit:GuestState;refresh:()=>Promise<unknown>}){
 const [pid,setPid]=useState("");const [choices,setChoices]=useState<string[]>([]);const [qty,setQty]=useState(1);
 const [cart,setCart]=useState<CartLine[]>([]);const [pending,setPending]=useState<Pending|null>(null);
 const [ready,setReady]=useState(false);const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");
 const lock=useRef(false);const key="kivora-live-dining-pending:"+visit.visit_id;
 const uid=useId();
 const action=useServerFn(diningLiveAction);const billLocked=!!visit.bill;
 const cred={token:args._token,slug:args._slug,secret:args._secret};
 useEffect(()=>{try{const raw=sessionStorage.getItem(key);if(raw){const p=JSON.parse(raw) as Pending;if(typeof p.request==="string"&&Array.isArray(p.items))setPending(p);}}catch{setMessage("Browser storage unavailable; order submission may be unavailable.");}setReady(true);},[key]);
 useEffect(()=>{if(pending&&visit.orders.some(t=>t.request_id===pending.request)){try{sessionStorage.removeItem(key);}catch{}setPending(null);setCart([]);setMessage("Order received.");}},[visit.orders,pending,key]);
 const options=useQuery({queryKey:["dine-in-live-options",uid,pid],enabled:visit.enabled&&!billLocked&&!!pid,queryFn:async()=>{
  const result=await action({data:{...cred,action:"options",product:pid}});
  if(!result.ok)throw Error("Meal options unavailable");
  return (result.value??[]) as Group[];
 },retry:false});
 const meal=products.find(p=>p.id===pid);
 const groups=options.data??[];
 const valid=!!meal&&options.isSuccess&&groups.every(g=>{const count=g.choices.filter(c=>choices.includes(c.id)).length;return count>=g.min_choices&&count<=g.max_choices;});
 const total=cart.reduce((sum,l)=>sum+l.qty*l.unit_price,0);
 const running=visit.orders.filter(t=>t.state!=="cancelled").reduce((sum,t)=>sum+Number(t.total),0);
 async function add(){
  if(lock.current||billLocked||!valid||!meal||pending||cart.length>=12)return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   const result=await action({data:{...cred,action:"quote",product:pid,choices}});
   const data=result.value;const error=!result.ok;
   const price=Number(data?.unit_price);
   if(error||data?.success!==true||!Number.isFinite(price)||price<=0||Number(data.available_stock)<qty)throw Error("Meal or options unavailable. Refresh and try again.");
   setCart(prev=>[...prev,{product_id:pid,name:meal.name,qty,unit_price:price,choice_ids:[...choices],labels:(data.selected_options??[]).map((o:{choice_name:string})=>o.choice_name)}]);
   setChoices([]);setQty(1);setPid("");
  }catch(e){setMessage(e instanceof Error?e.message:"Unable to quote meal");}
  finally{lock.current=false;setBusy(false);}
 }
 async function submit(){
  if(lock.current||!ready||!visit.enabled||billLocked||(!pending&&!cart.length))return;
  if(!pending&&!window.confirm("Send this order to the restaurant kitchen for "+money(total)+"?"))return;
  lock.current=true;setBusy(true);setMessage("");
  let request:Pending;
  try{
   request=pending??{request:crypto.randomUUID(),items:cart.map(({product_id,qty,unit_price,choice_ids})=>({product_id,qty,unit_price,choice_ids}))};
   // Persist the exact request before sending so a lost reply cannot create a duplicate.
   sessionStorage.setItem(key,JSON.stringify(request));setPending(request);
  }catch{setMessage("Browser storage is required to submit an order safely.");lock.current=false;setBusy(false);return;}
  try{
   const result=await action({data:{...cred,action:"submit",request:request.request,items:request.items}});
   if(!result.ok){
    if(result.refused&&!pending){try{sessionStorage.removeItem(key);}catch{}setPending(null);setMessage("Order refused. Review the menu, prices and limits before retrying.");}
    else setMessage("Order status uncertain. Retry the same request to avoid duplicates.");
   }else if(typeof result.value==="string"){
    setMessage("Order received. Refreshing kitchen status…");
   }else{setMessage("Order status uncertain. Retry the same request.");}
   await refresh();
  }catch{setMessage("Connection interrupted. Retry the same request.");}
  finally{lock.current=false;setBusy(false);}
 }
 if(!visit.enabled&&!visit.orders.length&&!visit.bill)return <p className="text-xs text-muted-foreground">Table ordering is not enabled. Ask staff to place your order.</p>;
 return <section className="space-y-3 rounded-xl border border-primary/30 bg-card p-3">
  <div className="flex items-center gap-2"><ShoppingBasket size={20} className="text-primary"/><h3 className="font-bold">Your dining cart</h3></div>
  <p className="text-xs font-semibold text-muted-foreground">Orders go to the restaurant kitchen. Confirm your choices before sending.</p>
  {visit.enabled&&!billLocked?<div className="space-y-3">
   <label className="block text-sm font-semibold">Choose food or drink<select className={field} value={pid} disabled={busy||!!pending} onChange={e=>{setPid(e.target.value);setChoices([]);setQty(1);}}><option value="">Select an item</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
   {pid&&options.isLoading?<p className="text-xs">Loading options…</p>:pid&&options.isError?<button type="button" className={btn} onClick={()=>void options.refetch()}>Retry options</button>:null}
   {pid&&options.isSuccess?groups.map(g=><fieldset key={g.id} className="space-y-1 rounded-lg border border-border p-2"><legend className="px-1 text-sm font-semibold">{g.name} ({g.min_choices===g.max_choices?g.min_choices:g.min_choices+"–"+g.max_choices})</legend>{g.choices.map(c=><label key={c.id} className="flex min-h-10 items-center justify-between gap-2 text-sm"><span className="flex gap-2"><input type="checkbox" checked={choices.includes(c.id)} disabled={busy||!!pending||(!choices.includes(c.id)&&g.choices.filter(x=>choices.includes(x.id)).length>=g.max_choices)} onChange={e=>setChoices(prev=>e.target.checked?[...prev,c.id]:prev.filter(x=>x!==c.id))}/>{c.name}</span><span>{c.price_adjustment?money(c.price_adjustment):"Included"}</span></label>)}</fieldset>):null}
   {pid?<label className="block text-sm font-semibold">Quantity<select className={field} value={qty} disabled={busy||!!pending} onChange={e=>setQty(Number(e.target.value))}>{Array.from({length:10},(_,i)=><option key={i+1}>{i+1}</option>)}</select></label>:null}
   <button type="button" className={primary} disabled={busy||!!pending||!valid||cart.length>=12} onClick={()=>void add()}>Quote & add to cart</button>
   {cart.map((l,i)=><div key={i} className="flex items-center justify-between gap-2 border-t border-border pt-2 text-sm"><div><p className="font-semibold">{l.qty} × {l.name}</p><p className="text-xs text-muted-foreground">{l.labels.join(", ")}</p></div><span>{money(l.qty*l.unit_price)}</span><button type="button" aria-label="Remove item" className={btn} disabled={busy||!!pending} onClick={()=>setCart(prev=>prev.filter((_,j)=>i!==j))}><Trash2 size={15}/></button></div>)}
   {cart.length?<p className="font-bold text-right">Cart total: {money(total)}</p>:null}
   {pending?<p className="text-xs text-muted-foreground">A pending order will be retried with its original request ID.</p>:null}
   <button type="button" className={primary+" w-full"} disabled={!ready||busy||(!pending&&!cart.length)} onClick={()=>void submit()}>{busy?"Working…":pending?"Retry order":"Send order"}</button>
   {message?<p role="status" className="text-sm">{message}</p>:null}
  </div>:<p className="text-sm">{billLocked?"Bill requested; new tickets are blocked.":"Ordering disabled; previous tickets remain visible."}</p>}
  {visit.orders.length?<div className="space-y-2"><h4 className="font-bold">Table orders</h4>{visit.orders.map(t=><TicketCard key={t.id} ticket={t}/>)}<p className="font-bold">Running total: {money(running)}</p></div>:null}
 <LiveBill visit={visit} args={cred} busy={busy||!!pending||cart.length>0} refresh={refresh}/>
 </section>;
}

export function DiningLiveOwner({sellerId}:{sellerId:string}){
 const drain=useServerFn(diningOwnerSmsDrain);
 const q=useQuery({queryKey:["dine-in-live-owner",sellerId],queryFn:async()=>{
  const {data,error}=await db().rpc("dine_in_live_owner_status");
  if(error)throw Error("Restaurant kitchen unavailable");
  if(data?.enabled||data?.orders?.length){
   void supabase.auth.getSession().then(({data:session})=>{const token=session.session?.access_token;if(token)return drain({headers:{Authorization:"Bearer "+token}});}).catch(()=>{});
  }
  return data as OwnerState;
 },retry:false,refetchInterval:10000});
 const direct=useQuery({queryKey:["dining-direct-owner",sellerId],queryFn:async()=>{const {data,error}=await db().rpc("dine_in_direct_owner_state");if(error)throw Error("Table request service unavailable");return data as DirectOwner;},retry:false,refetchInterval:7000});
 const lock=useRef(false);const [busy,setBusy]=useState(false);const [amounts,setAmounts]=useState<Record<string,string>>({});
 async function run(fn:string,args:Record<string,unknown>){
  if(lock.current)return;lock.current=true;setBusy(true);
  try{const {data,error}=await db().rpc(fn,args);if(error||!data)throw Error("Action refused. Check order, payment and restaurant status.");await Promise.all([q.refetch(),direct.refetch()]);toast.success("Restaurant status updated");}
  catch(e){toast.error(e instanceof Error?e.message:"Action unavailable");}
  finally{lock.current=false;setBusy(false);}
 }
 const orders=q.data?.orders??[],bills=q.data?.bills??[];
 const contacts=new Map((direct.data?.contacts??[]).map(c=>[c.order_id,c]));
 const needsCash=(order:Ticket)=>order.state==="served"&&contacts.has(order.id)&&!contacts.get(order.id)?.prepaid&&
   !bills.some(b=>b.visit_id===order.visit_id&&(b.state!=="requested"||Boolean(b.momo_state&&b.momo_state!=="failed")));
 const [showHistory,setShowHistory]=useState(false);
 const settled=bills.filter(b=>b.state==="cash_received"||b.state==="momo_received");
 const history=orders.filter(t=>["served","cancelled"].includes(t.state)&&!needsCash(t));
 const visits=[...new Set(orders.filter(o=>!contacts.has(o.id)).map(o=>o.visit_id))].filter(v=>!bills.some(b=>b.visit_id===v)).map(v=>({id:v,orders:orders.filter(o=>o.visit_id===v)})).filter(v=>v.orders.some(o=>o.state==="served")&&v.orders.every(o=>["served","cancelled"].includes(o.state)));
 return <section className="space-y-3 rounded-xl border border-border bg-card p-4"><div className="flex items-center justify-between gap-2"><h2 className="font-bold">Restaurant orders</h2><button className={btn} type="button" onClick={()=>{void q.refetch();void direct.refetch();}}>Refresh</button></div>
 {direct.isError?<p className="text-xs text-muted-foreground">Code-free table request service unavailable. Confirm the database update.</p>:direct.data&&!direct.data.enabled?<p className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">Code-free table ordering is not enabled for this restaurant.</p>:null}
 {direct.data?.payments?.map(p=><section key={p.reference} className="space-y-1 rounded-xl border border-border bg-muted/40 p-3 text-sm"><h3 className="font-bold">{p.label} · {money(p.amount)}</h3><p>{p.state==="review"?"Mobile Money requires refund review":"Awaiting Mobile Money confirmation"}</p><p>Do not prepare or request another payment.</p><p className="break-all text-xs">{p.reference}</p></section>)}
 {direct.data?.requests?.length?<section className="space-y-2"><h3 className="font-bold">Waiting for table confirmation ({direct.data.requests.length})</h3><div className="grid gap-3 sm:grid-cols-2">{direct.data.requests.map(t=><TicketCard key={t.id} ticket={{...t, state:"pending confirmation"}} controls={<div className="space-y-2"><p className="text-sm font-semibold">{t.customer_name} · {t.phone}</p><p className="text-xs text-muted-foreground">Pay when you receive your order. Confirm the customer is present before accepting.</p><div className="flex flex-wrap gap-2"><button type="button" className={primary} disabled={busy} onClick={()=>{if(window.confirm("Confirm the customer is physically at "+t.table_label+" and accept this order?"))void run("dine_in_direct_owner_confirm",{_id:t.id,_accept:true});}}>Confirm & accept</button><button type="button" className={btn} disabled={busy} onClick={()=>{if(window.confirm("Decline this request without reserving stock?"))void run("dine_in_direct_owner_confirm",{_id:t.id,_accept:false});}}>Decline</button></div></div>}/>)}</div></section>:null}
 {q.isError?<p className="text-sm">Live kitchen unavailable.</p>:<p className="text-sm">{q.isLoading?"Loading…":q.data?.enabled?"Live ordering enabled":"New live orders disabled"}</p>}
 {q.isSuccess&&direct.isSuccess&&orders.length===0&&!direct.data?.requests?.length&&!direct.data?.payments?.length&&!bills.length?<div className="rounded-xl bg-muted/40 p-6 text-center text-sm text-muted-foreground">No restaurant orders yet.</div>:null}
 {[
   {name:"Awaiting cash",states:["served"]},
   {name:"New orders",states:["received"]},
   {name:"In preparation",states:["accepted","preparing"]},
   {name:"Ready to serve",states:["ready"]},

 ].map(group=>{
   const items=orders.filter(t=>group.states.includes(t.state)&&(t.state!=="served"||needsCash(t)));
   if(!items.length)return null;
   return <section key={group.name} className="space-y-2"><h3 className="font-bold">{group.name} <span className="ml-1 text-sm text-muted-foreground">({items.length})</span></h3><div className="grid gap-3 sm:grid-cols-2">{items.map(t=><TicketCard key={t.id} ticket={t} controls={<div className="space-y-2">{contacts.has(t.id)?<p className="text-sm font-semibold">{contacts.get(t.id)?.name??"Guest"}{contacts.get(t.id)?.phone?" · "+contacts.get(t.id)?.phone:""} <span className="block text-xs font-normal text-muted-foreground">{contacts.get(t.id)?.prepaid?"Mobile Money paid · do not collect cash":"Pay when you receive your order"}</span></p>:null}{needsCash(t)?<button type="button" className={primary} disabled={busy||bills.some(b=>b.visit_id===t.visit_id&&b.momo_state&&b.momo_state!=="failed")} onClick={()=>{if(window.confirm("Confirm that you physically received "+money(t.total)+" in cash for this order."))void run("dine_in_direct_owner_cash",{_id:t.id,_amount:Number(t.total)});}}>Confirm cash received · {money(t.total)}</button>:null}<div className="flex flex-wrap gap-2">{(next[t.state]??[]).map(s=><button type="button" key={s} className={s==="cancelled"?btn:primary} disabled={busy} onClick={()=>{if(window.confirm(s==="cancelled"?"Cancel this real order and restore reserved stock?":s==="accepted"?"Accept this order? Confirm the customer is at the table before preparing.":"Mark order "+s+"?"))void run("dine_in_live_owner_advance",{_id:t.id,_next:s});}}>{s==="accepted"?"Accept order":s==="preparing"?"Start preparing":s==="ready"?"Mark ready":s==="served"?"Mark served":label[s]}</button>)}</div></div>}/>)}</div></section>;
 })}
 {orders.some(t=>!["received","accepted","preparing","ready","served","cancelled"].includes(t.state))?<div className="grid gap-3 sm:grid-cols-2">{orders.filter(t=>!["received","accepted","preparing","ready","served","cancelled"].includes(t.state)).map(t=><TicketCard key={t.id} ticket={t}/>)}</div>:null}
 {visits.map(v=><div key={v.id} className="rounded-lg border border-border p-3"><p className="font-bold">{v.orders[0].table_label} · {money(v.orders.filter(o=>o.state==="served").reduce((a,o)=>a+Number(o.total),0))}</p><button type="button" className={btn} disabled={busy} onClick={()=>{if(window.confirm("Freeze the bill for this visit? No further orders can be added."))void run("dine_in_live_owner_request_bill",{_visit:v.id});}}>Request bill for guest</button></div>)}
 {(history.length>0||settled.length>0)&&<button type="button" aria-expanded={showHistory} onClick={()=>setShowHistory(v=>!v)} className={btn}>{showHistory?"Hide history":"Show history"} · {history.length} past orders · {settled.length} receipts</button>}
 {showHistory&&history.length>0&&<div className="grid gap-3 sm:grid-cols-2">{history.map(t=><TicketCard key={t.id} ticket={t}/>)}</div>}
 {bills.filter(b=>showHistory||!settled.includes(b)).map(b=><article key={b.visit_id} className="space-y-2 rounded-lg border border-border p-3"><h3 className="font-bold">{b.table_label} · {money(b.amount)}</h3><p className="text-sm">{b.state==="requested"?"Awaiting payment":b.state==="cash_received"?"Cash received":b.state==="momo_received"?"Mobile Money received":"Check payment status"}</p>{b.state==="requested"&&b.momo_state&&b.momo_state!=="failed"?<p className="text-sm text-muted-foreground">Mobile Money is unresolved. Do not accept another payment.</p>:b.state==="requested"?<><label className="block text-sm">Actual cash received (GH₵)<input type="text" inputMode="decimal" className={field} value={amounts[b.visit_id]??""} onChange={e=>setAmounts(a=>({...a,[b.visit_id]:e.target.value}))}/></label><button type="button" className={primary} disabled={busy||!/^\d+(\.\d{1,2})?$/.test(amounts[b.visit_id]??"")||Number(amounts[b.visit_id])!==Number(b.amount)} onClick={()=>{if(window.confirm("Confirm you physically received "+money(b.amount)+" in cash. Never confirm a pending Mobile Money payment."))void run("dine_in_live_owner_cash_received",{_visit:b.visit_id,_amount:Number(amounts[b.visit_id])});}}>Confirm cash received</button></>:null}</article>)}
 </section>;
}
