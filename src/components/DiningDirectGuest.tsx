import {useEffect,useId,useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {ShoppingBasket,Trash2} from "lucide-react";
import {diningDirectAction} from "@/lib/dining-direct.functions";
import type {Product} from "@/lib/store";

const field="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm";
const btn="min-h-11 rounded-lg border border-border px-3 text-sm font-semibold disabled:opacity-50";
const primary="min-h-11 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50";
const money=(n:number)=>"GH₵ "+Number(n).toFixed(2);
const labels:Record<string,string>={pending:"Waiting for restaurant confirmation",accepted:"Order accepted",preparing:"Preparing your order",ready:"Ready to serve",served:"Order served · pay staff",paid:"Payment received",declined:"Restaurant declined the request",expired:"Request expired",cancelled:"Order cancelled"};
type Line={product_id:string;qty:number;unit_price:number;choice_ids:string[]};
type Cart=Line&{name:string;labels:string[]};
type Group={id:string;name:string;min_choices:number;max_choices:number;choices:{id:string;name:string;price_adjustment:number}[]};
type Payload={name:string;phone:string;items:Line[]};
type Saved={id:string;secret:string;pending?:Payload};
type Status={id:string;table_label:string;state:string;total:number;items:{name:string;qty:number;unit_price:number;options?:{choice_name:string}[]}[];paid_at?:string};
const terminal=["paid","declined","expired","cancelled"];

export function useDiningDirectAvailability(slug:string,token:string,enabled:boolean){
 const action=useServerFn(diningDirectAction);
 return useQuery({queryKey:["dining-direct-availability",slug,token],enabled,retry:false,refetchInterval:30000,queryFn:async()=>{
  const r=await action({data:{action:"availability",slug,token}});
  if(!r.ok&&!r.refused)throw Error("Ordering availability unknown");
  return r.ok&&r.value===true;
 }});
}

export function DiningDirectGuest({slug,token,products,enabled,selected,onSelect}:{slug:string;token:string;products:Product[];enabled:boolean;selected:string;onSelect:(id:string)=>void}){
 const action=useServerFn(diningDirectAction),uid=useId();
 const key="kivora-direct-dining:"+slug+":"+token;
 const [saved,setSaved]=useState<Saved|null>(null),[hydrated,setHydrated]=useState(false);
 const [cart,setCart]=useState<Cart[]>([]),[name,setName]=useState(""),[phone,setPhone]=useState("");
 const [choices,setChoices]=useState<string[]>([]),[qty,setQty]=useState(1),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 useEffect(()=>{try{const raw=sessionStorage.getItem(key);if(raw){const p=JSON.parse(raw);if(typeof p.id==="string"&&typeof p.secret==="string")setSaved(p);}}catch{}setHydrated(true);},[key]);
 useEffect(()=>{setChoices([]);setQty(1);},[selected]);
 const status=useQuery({queryKey:["dining-direct-status",uid,saved?.id],enabled:hydrated&&!!saved,refetchInterval:7000,retry:false,queryFn:async()=>{
  const r=await action({data:{action:"status",id:saved!.id,secret:saved!.secret}});
  if(!r.ok)throw Error("Could not verify request");
  return r.value as Status|null;
 }});
 useEffect(()=>{if(saved?.pending&&status.data?.id===saved.id){
  const clean={id:saved.id,secret:saved.secret};try{sessionStorage.setItem(key,JSON.stringify(clean));}catch{}
  setSaved(clean);setName("");setPhone("");setCart([]);
 }},[saved,status.data,key]);
 const options=useQuery({queryKey:["dining-direct-options",slug,token,selected],enabled:enabled&&!!selected&&!saved,retry:false,queryFn:async()=>{
  const r=await action({data:{action:"options",slug,token,product:selected}});
  if(!r.ok)throw Error("Options unavailable");return (r.value??[]) as Group[];
 }});
 const product=products.find(p=>p.id===selected),groups=options.data??[];
 const valid=!!product&&options.isSuccess&&groups.every(g=>{const n=g.choices.filter(c=>choices.includes(c.id)).length;return n>=g.min_choices&&n<=g.max_choices;});
 const total=cart.reduce((a,l)=>a+l.qty*l.unit_price,0);
 const normalized=phone.trim().replace(/[\s-]/g,"").replace(/^\+233/,"233").replace(/^0/,"233");
 const canSubmit=cart.length>0&&total<=1000&&cart.reduce((a,l)=>a+l.qty,0)<=30&&name.trim().length>=2&&name.trim().length<=80&&/^233\d{9}$/.test(normalized);
 async function add(){
  if(lock.current||!valid||!product||saved||cart.length>=12)return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   const r=await action({data:{action:"quote",slug,token,product:product.id,choices}});
   const price=Number(r.value?.unit_price);
   if(!r.ok||r.value?.success!==true||!Number.isFinite(price)||price<=0||Number(r.value.available_stock)<qty)throw Error("Meal unavailable. Check the options and stock.");
   setCart(c=>[...c,{product_id:product.id,name:product.name,qty,unit_price:price,choice_ids:[...choices],labels:(r.value.selected_options??[]).map((x:{choice_name:string})=>x.choice_name)}]);onSelect("");
  }catch(e){setMessage(e instanceof Error?e.message:"Unable to add item");}
  finally{lock.current=false;setBusy(false);}
 }
 async function submit(){
  if(lock.current||!hydrated||!enabled||(!saved&&!canSubmit)||saved&&!saved.pending)return;
  lock.current=true;setBusy(true);setMessage("");
  let request:Saved;
  try{
   request=saved??{id:crypto.randomUUID(),secret:crypto.randomUUID(),pending:{name:name.trim(),phone:normalized,items:cart.map(({product_id,qty,unit_price,choice_ids})=>({product_id,qty,unit_price,choice_ids}))}};
   // Retain exact payload only while delivery is uncertain. Remove personal data once confirmed.
   sessionStorage.setItem(key,JSON.stringify(request));setSaved(request);
  }catch{setMessage("Browser storage is required to avoid duplicate requests.");lock.current=false;setBusy(false);return;}
  try{
   const r=await action({data:{action:"submit",slug,token,id:request.id,secret:request.secret,...request.pending!}});
   if(r.ok&&r.value===request.id){
    const clean={id:request.id,secret:request.secret};sessionStorage.setItem(key,JSON.stringify(clean));setSaved(clean);setCart([]);setName("");setPhone("");setMessage("Request sent. Waiting for staff to confirm.");
   }else if(r.refused&&!saved){
    sessionStorage.removeItem(key);setSaved(null);setMessage("Request not accepted. Review your cart or ask staff.");
   }else setMessage("Request status uncertain. Retry the same request or ask staff.");
   if(saved)void status.refetch();
  }catch{setMessage("Connection interrupted. Retry the same request to avoid duplicates.");}
  finally{lock.current=false;setBusy(false);}
 }
 function reset(){if(!status.data||!terminal.includes(status.data.state))return;try{sessionStorage.removeItem(key);}catch{}setSaved(null);setCart([]);setName("");setPhone("");setMessage("");onSelect("");}
 if(!hydrated)return null;
 if(saved){
  const data=status.data;
  return <section id="dining-order" className="space-y-3 rounded-xl border border-primary/30 bg-card p-4">
   <h2 className="font-bold">{data?labels[data.state]??data.state:"Checking your order request…"}</h2>
   {data?<><p className="text-sm font-semibold">{data.table_label} · {data.id.slice(0,8).toUpperCase()}</p>{data.items.map((i,k)=><div key={k} className="flex justify-between gap-2 text-sm"><div>{i.qty} × {i.name}{i.options?.length?<p className="text-xs text-muted-foreground">{i.options.map(o=>o.choice_name).join(", ")}</p>:null}</div><span>{money(i.qty*i.unit_price)}</span></div>)}<div className="flex justify-between border-t border-border pt-2 font-bold"><span>{data.state==="paid"?"Amount paid":"Order total"}</span>{money(data.total)}</div><p className="text-sm">{data.state==="pending"?"Staff will confirm you are at the table before preparing your order.":data.state==="paid"?"Cash payment recorded by the restaurant. Save this receipt if needed.":terminal.includes(data.state)?"": "Pay when you receive your order."}</p>{terminal.includes(data.state)?<button className={primary+" w-full"} type="button" onClick={reset}>Start another order</button>:null}</>:<><p className="text-sm text-muted-foreground">Do not send a second order while the first request is unresolved.</p>{saved.pending&&enabled?<button type="button" className={primary} disabled={busy} onClick={()=>void submit()}>{busy?"Checking…":"Retry same request"}</button>:null}</>}
   <button type="button" className={btn} onClick={()=>void status.refetch()}>Refresh status</button>
   {status.isError?<p role="alert" className="text-xs text-muted-foreground">Status unavailable. Ask restaurant staff before placing another order.</p>:null}
   {message?<p role="status" className="text-sm">{message}</p>:null}
  </section>;
 }
 if(!enabled)return <section id="dining-order" className="rounded-xl border border-border bg-card p-4 text-sm">Online table ordering is not available yet. You can browse the menu and order with staff.</section>;
 return <section id="dining-order" className="space-y-3 rounded-xl border border-primary/30 bg-card p-4">
  <div className="flex items-center gap-2"><ShoppingBasket className="text-primary" size={21}/><h2 className="font-bold">Your order</h2></div>
  <label className="block text-sm font-semibold">Choose food or drink<select className={field} value={selected} disabled={busy} onChange={e=>onSelect(e.target.value)}><option value="">Select from the menu</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  {product&&options.isLoading?<p className="text-sm">Loading choices…</p>:null}{product&&options.isError?<button type="button" className={btn} onClick={()=>void options.refetch()}>Retry options</button>:null}
  {product&&options.isSuccess?<>{groups.map(g=><fieldset className="space-y-2 rounded-lg border border-border p-3" key={g.id}><legend className="font-semibold text-sm">{g.name} ({g.min_choices}–{g.max_choices})</legend>{g.choices.map(c=><label className="flex min-h-10 items-center justify-between gap-2 text-sm" key={c.id}><span className="flex gap-2"><input type="checkbox" checked={choices.includes(c.id)} disabled={busy||!choices.includes(c.id)&&g.choices.filter(x=>choices.includes(x.id)).length>=g.max_choices} onChange={e=>setChoices(prev=>e.target.checked?[...prev,c.id]:prev.filter(x=>x!==c.id))}/>{c.name}</span>{c.price_adjustment?money(c.price_adjustment):"Included"}</label>)}</fieldset>)}
  <label className="block text-sm font-semibold">Quantity<select className={field} value={qty} disabled={busy} onChange={e=>setQty(Number(e.target.value))}>{Array.from({length:10},(_,i)=><option key={i+1}>{i+1}</option>)}</select></label>
  <button type="button" className={primary} disabled={busy||!valid||cart.length>=12} onClick={()=>void add()}>Add to order</button></>:null}
  {cart.map((l,i)=><div className="flex items-center justify-between gap-2 border-t border-border pt-2 text-sm" key={i}><div><p className="font-semibold">{l.qty} × {l.name}</p><p className="text-xs text-muted-foreground">{l.labels.join(", ")}</p></div><span>{money(l.qty*l.unit_price)}</span><button type="button" className={btn} aria-label="Remove item" disabled={busy} onClick={()=>setCart(c=>c.filter((_,j)=>j!==i))}><Trash2 size={16}/></button></div>)}
  {cart.length>0?<><div className="flex justify-between font-bold"><span>Total</span>{money(total)}</div><label className="block text-sm font-semibold">Your name<input className={field} value={name} maxLength={80} disabled={busy} autoComplete="name" onChange={e=>setName(e.target.value)}/></label><label className="block text-sm font-semibold">Phone number<input className={field} value={phone} maxLength={20} type="tel" autoComplete="tel" disabled={busy} placeholder="024 000 0000" onChange={e=>setPhone(e.target.value)}/></label><p className="text-xs text-muted-foreground">Your name and phone are shared only with this restaurant for order service. No account is created or SMS sent by this form.</p>
   <div className="rounded-lg border border-primary bg-primary-soft p-3"><p className="font-bold">Pay when you receive your order</p><p className="text-xs">Staff will check your table before preparing food.</p></div>
   <p className="text-xs text-muted-foreground">Mobile Money prepayment is not available yet.</p>
   <button type="button" className={primary+" w-full"} disabled={busy||!canSubmit} onClick={()=>void submit()}>{busy?"Sending…":"Place order"}</button></>:null}
  {message?<p role="status" className="text-sm">{message}</p>:null}
 </section>;
}
