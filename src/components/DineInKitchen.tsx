import {useEffect,useId,useRef,useState,type ReactNode} from "react";
import {useQuery} from "@tanstack/react-query";
import {ChefHat,ShoppingBasket,Trash2} from "lucide-react";
import {toast} from "sonner";
import {supabase} from "@/integrations/supabase/client";
import type {Product} from "@/lib/store";
import {DiningGuestBill,DiningOwnerBills,useDiningBill} from "@/components/DineInBills";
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
type Ticket={id:string;request_id?:string;table_label?:string;dining_category?:string;state:string;total:number;items:TicketLine[];created_at:string};
type GuestState={visit_id:string;enabled:boolean;tickets:Ticket[]};
type Pending={request:string;items:Line[]};
const label:Record<string,string>={received:"Received",accepted:"Accepted",preparing:"Preparing",ready:"Ready",served:"Served",cancelled:"Cancelled"};
const next:Record<string,string[]>={received:["accepted","cancelled"],accepted:["preparing","cancelled"],preparing:["ready"],ready:["served"]};

function TicketCard({ticket,controls}:{ticket:Ticket;controls?:ReactNode}){
 return <article className="space-y-2 rounded-xl border border-border bg-background p-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-bold">{ticket.table_label??"Test ticket"} · {ticket.id.slice(0,8).toUpperCase()}</p>{ticket.dining_category?<p className="text-xs font-semibold text-primary">{ticket.dining_category}</p>:null}<p className="text-xs text-muted-foreground">{new Date(ticket.created_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</p></div><span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-bold text-primary">{label[ticket.state]??ticket.state}</span></div>
  {ticket.items.map((item,i)=><div key={item.product_id+":"+i} className="flex justify-between gap-3 text-sm"><div><p>{item.qty} × {item.name}</p>{item.options?.length?<p className="text-xs text-muted-foreground">{item.options.map(o=>o.choice_name).join(", ")}</p>:null}</div><span className="shrink-0 font-semibold">{money(item.unit_price*item.qty)}</span></div>)}
  <div className="flex justify-between border-t border-border pt-2 text-sm font-bold"><span>Test subtotal</span><span>{money(ticket.total)}</span></div>
  {controls}
 </article>;
}

export function DiningOwnerKitchen({sellerId}:{sellerId:string}){
 const q=useQuery({queryKey:["dine-in-kitchen-owner",sellerId],queryFn:async()=>{
  const {data,error}=await db().rpc("dine_in_owner_kitchen");
  if(error)throw Error("Kitchen pilot unavailable");
  return data as {enabled:boolean;tickets:Ticket[]};
 },retry:false,refetchInterval:10000});
 const [busy,setBusy]=useState(false);const lock=useRef(false);
 async function advance(id:string,state:string){
  if(lock.current)return;lock.current=true;setBusy(true);
  try{const {data,error}=await db().rpc("dine_in_owner_advance_ticket",{_id:id,_next:state});
   if(error||data!==true)throw Error("Could not update ticket");await q.refetch();
  }catch(e){toast.error(e instanceof Error?e.message:"Could not update ticket");}
  finally{lock.current=false;setBusy(false);}
 }
 return <div className="space-y-3"><section className="space-y-3 rounded-xl border border-border bg-card p-4">
  <div className="flex items-center gap-2"><ChefHat size={22} className="text-primary"/><h2 className="font-bold">Kitchen dashboard</h2></div>
  <p className="text-sm text-muted-foreground">Test tickets only. Do not prepare or serve food from these tickets. No stock is reserved, no order is charged and no payment is recorded.</p>
  {q.isLoading?<p className="text-sm">Loading kitchen…</p>:q.isError?<><p className="text-sm">Kitchen service unavailable.</p><button type="button" className={btn} onClick={()=>void q.refetch()}>Retry</button></>:<>
   <div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{q.data?.enabled?"Test pilot enabled":"Test pilot disabled"}</span><button type="button" className={btn} onClick={()=>void q.refetch()}>Refresh</button></div>
   {q.data?.tickets.length?<div className="grid gap-3 sm:grid-cols-2">{q.data.tickets.map(t=><TicketCard key={t.id} ticket={t} controls={q.data?.enabled?<div className="flex flex-wrap gap-2">{(next[t.state]??[]).map(s=><button type="button" className={s==="cancelled"?btn:primary} disabled={busy} key={s} onClick={()=>{if(s!=="cancelled"||window.confirm("Cancel this test ticket?"))void advance(t.id,s);}}>{s==="cancelled"?"Cancel":s==="accepted"?"Accept":s==="preparing"?"Start preparing":s==="ready"?"Mark ready":"Mark served"}</button>)}</div>:null}/>)}</div>:<p className="text-sm text-muted-foreground">No test tickets yet.</p>}
  </>}
 </section><DiningOwnerBills sellerId={sellerId}/></div>;
}
export function DiningGuestKitchen({slug,token,secret,products}:{slug:string;token:string;secret:string;products:Product[]}){
 const uid=useId();const args={_token:token,_slug:slug,_secret:secret};
 const q=useQuery({queryKey:["dine-in-kitchen-guest",slug,token,uid],queryFn:async()=>{
  const {data,error}=await db().rpc("dine_in_guest_kitchen_state",args);
  if(error)throw Error("Kitchen unavailable");
  return data as GuestState|null;
 },retry:false,refetchInterval:10000});
 if(q.isLoading)return <p className="text-xs text-muted-foreground">Checking kitchen availability…</p>;
 if(q.isError||!q.data)return <p className="text-xs text-muted-foreground">Table ordering is unavailable. Ask staff.</p>;
 return <KitchenCart key={q.data.visit_id} args={args} products={products} visit={q.data} refresh={()=>q.refetch()}/>;
}
function KitchenCart({args,products,visit,refresh}:{args:{_token:string;_slug:string;_secret:string};products:Product[];visit:GuestState;refresh:()=>Promise<unknown>}){
 const [pid,setPid]=useState("");const [choices,setChoices]=useState<string[]>([]);const [qty,setQty]=useState(1);
 const [cart,setCart]=useState<CartLine[]>([]);const [pending,setPending]=useState<Pending|null>(null);
 const [ready,setReady]=useState(false);const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");
 const lock=useRef(false);const key="kivora-kitchen-pending:"+visit.visit_id;
 const uid=useId();
 const bill=useDiningBill(args);const billLocked=!!bill.data?.bill;
 useEffect(()=>{try{const raw=sessionStorage.getItem(key);if(raw){const p=JSON.parse(raw) as Pending;if(typeof p.request==="string"&&Array.isArray(p.items))setPending(p);}}catch{setMessage("Browser storage unavailable; test submission may be unavailable.");}setReady(true);},[key]);
 useEffect(()=>{if(pending&&visit.tickets.some(t=>t.request_id===pending.request)){try{sessionStorage.removeItem(key);}catch{}setPending(null);setCart([]);setMessage("Test ticket received.");}},[visit.tickets,pending,key]);
 const options=useQuery({queryKey:["dine-in-kitchen-options",uid,pid],enabled:visit.enabled&&!billLocked&&!!pid,queryFn:async()=>{
  const {data,error}=await db().rpc("dine_in_guest_meal_options",{...args,_product:pid});
  if(error)throw Error("Meal options unavailable");
  return (data??[]) as Group[];
 },retry:false});
 const meal=products.find(p=>p.id===pid);
 const groups=options.data??[];
 const valid=!!meal&&options.isSuccess&&groups.every(g=>{const count=g.choices.filter(c=>choices.includes(c.id)).length;return count>=g.min_choices&&count<=g.max_choices;});
 const total=cart.reduce((sum,l)=>sum+l.qty*l.unit_price,0);
 const running=visit.tickets.filter(t=>t.state!=="cancelled").reduce((sum,t)=>sum+Number(t.total),0);
 async function add(){
  if(lock.current||billLocked||!valid||!meal||pending||cart.length>=12)return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   const {data,error}=await db().rpc("dine_in_guest_meal_quote",{...args,_product:pid,_choices:choices});
   const price=Number(data?.unit_price);
   if(error||data?.success!==true||!Number.isFinite(price)||price<=0||Number(data.available_stock)<qty)throw Error("Meal or options unavailable. Refresh and try again.");
   setCart(prev=>[...prev,{product_id:pid,name:meal.name,qty,unit_price:price,choice_ids:[...choices],labels:(data.selected_options??[]).map((o:{choice_name:string})=>o.choice_name)}]);
   setChoices([]);setQty(1);setPid("");
  }catch(e){setMessage(e instanceof Error?e.message:"Unable to quote meal");}
  finally{lock.current=false;setBusy(false);}
 }
 async function submit(){
  if(lock.current||!ready||!visit.enabled||billLocked||(!pending&&!cart.length))return;
  lock.current=true;setBusy(true);setMessage("");
  let request:Pending;
  try{
   request=pending??{request:crypto.randomUUID(),items:cart.map(({product_id,qty,unit_price,choice_ids})=>({product_id,qty,unit_price,choice_ids}))};
   // Persist the exact request before sending so a lost reply cannot create a duplicate.
   sessionStorage.setItem(key,JSON.stringify(request));setPending(request);
  }catch{setMessage("Browser storage is required to submit a test ticket safely.");lock.current=false;setBusy(false);return;}
  try{
   const {data,error}=await db().rpc("dine_in_submit_kitchen_ticket",{...args,_request_id:request.request,_items:request.items});
   if(error){
    if(error.code==="P0001"){try{sessionStorage.removeItem(key);}catch{}setPending(null);setMessage("Ticket refused. Review the menu, prices and limits before retrying.");}
    else setMessage("Ticket status uncertain. Retry the same request to avoid duplicates.");
   }else if(typeof data==="string"){
    setMessage("Test ticket received. Refreshing kitchen status…");
   }else{setMessage("Ticket status uncertain. Retry the same request.");}
   await refresh();
  }catch{setMessage("Connection interrupted. Retry the same request.");}
  finally{lock.current=false;setBusy(false);}
 }
 if(!visit.enabled&&!visit.tickets.length)return <p className="text-xs text-muted-foreground">Table ordering is not enabled. Ask staff to place your order.</p>;
 return <section className="space-y-3 rounded-xl border border-primary/30 bg-card p-3">
  <div className="flex items-center gap-2"><ShoppingBasket size={20} className="text-primary"/><h3 className="font-bold">Test dining cart</h3></div>
  <p className="text-xs font-semibold text-muted-foreground">Kitchen pilot only. No real food order, payment or stock reservation.</p>
  {visit.enabled&&!billLocked?<div className="space-y-3">
   <label className="block text-sm font-semibold">Choose food or drink<select className={field} value={pid} disabled={busy||!!pending} onChange={e=>{setPid(e.target.value);setChoices([]);setQty(1);}}><option value="">Select an item</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} · {money(p.price)}</option>)}</select></label>
   {pid&&options.isLoading?<p className="text-xs">Loading options…</p>:pid&&options.isError?<button type="button" className={btn} onClick={()=>void options.refetch()}>Retry options</button>:null}
   {pid&&options.isSuccess?groups.map(g=><fieldset key={g.id} className="space-y-1 rounded-lg border border-border p-2"><legend className="px-1 text-sm font-semibold">{g.name} ({g.min_choices===g.max_choices?g.min_choices:g.min_choices+"–"+g.max_choices})</legend>{g.choices.map(c=><label key={c.id} className="flex min-h-10 items-center justify-between gap-2 text-sm"><span className="flex gap-2"><input type="checkbox" checked={choices.includes(c.id)} disabled={busy||!!pending||(!choices.includes(c.id)&&g.choices.filter(x=>choices.includes(x.id)).length>=g.max_choices)} onChange={e=>setChoices(prev=>e.target.checked?[...prev,c.id]:prev.filter(x=>x!==c.id))}/>{c.name}</span><span>{c.price_adjustment?money(c.price_adjustment):"Included"}</span></label>)}</fieldset>):null}
   {pid?<label className="block text-sm font-semibold">Quantity<select className={field} value={qty} disabled={busy||!!pending} onChange={e=>setQty(Number(e.target.value))}>{Array.from({length:10},(_,i)=><option key={i+1}>{i+1}</option>)}</select></label>:null}
   <button type="button" className={primary} disabled={busy||!!pending||!valid||cart.length>=12} onClick={()=>void add()}>Quote & add to cart</button>
   {cart.map((l,i)=><div key={i} className="flex items-center justify-between gap-2 border-t border-border pt-2 text-sm"><div><p className="font-semibold">{l.qty} × {l.name}</p><p className="text-xs text-muted-foreground">{l.labels.join(", ")}</p></div><span>{money(l.qty*l.unit_price)}</span><button type="button" aria-label="Remove item" className={btn} disabled={busy||!!pending} onClick={()=>setCart(prev=>prev.filter((_,j)=>i!==j))}><Trash2 size={15}/></button></div>)}
   {cart.length?<p className="font-bold text-right">Test cart total: {money(total)}</p>:null}
   {pending?<p className="text-xs text-muted-foreground">A pending ticket will be retried with its original request ID.</p>:null}
   <button type="button" className={primary+" w-full"} disabled={!ready||busy||(!pending&&!cart.length)} onClick={()=>void submit()}>{busy?"Working…":pending?"Retry test ticket":"Send test ticket"}</button>
   {message?<p role="status" className="text-sm">{message}</p>:null}
  </div>:<p className="text-sm">{billLocked?"Test bill requested; new tickets are blocked.":"Test pilot disabled; previous tickets remain visible."}</p>}
  {visit.tickets.length?<div className="space-y-2"><h4 className="font-bold">Table test tickets</h4>{visit.tickets.map(t=><TicketCard key={t.id} ticket={t}/>)}<p className="font-bold">Running test total: {money(running)}</p></div>:null}
 <DiningGuestBill args={args} query={bill} cartBusy={busy||!!pending||cart.length>0} onChanged={refresh}/>
 </section>;
}
