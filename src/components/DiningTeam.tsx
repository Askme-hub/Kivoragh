import {useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {ChefHat,RefreshCw} from "lucide-react";
import {toast} from "sonner";
import {supabase} from "@/integrations/supabase/client";

const roles={waiter:"Waiter",kitchen:"Kitchen",cashier:"Restaurant cashier"};
type Duty=keyof typeof roles;
type Member={id:string;name:string;employee:string;shop:string;duty:Duty;accepted:boolean;open:boolean};
type List={members:Member[];capacity:number|null;open:boolean|null};
type Ticket={id:string;table:string;area:string;state:string;paid:boolean;name:string|null;phone:string|null;total:number|null;items:{name:string;qty:number;extras:string[]|null}[]};
const control="min-h-11 rounded-xl border border-border bg-background px-3 text-sm font-semibold disabled:opacity-50";
const primary="min-h-11 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50";
const card="space-y-3 rounded-2xl border border-border bg-card p-4";
const amount=(n:number)=>"GH₵ "+Number(n).toFixed(2);
async function rpc<T>(name:string,args:Record<string,unknown>):Promise<T>{
 const {data,error}=await (supabase as any).rpc("dining_team_"+name,args);
 if(error||data==null)throw Error("Restaurant staff service unavailable");
 return data as T;
}

export function DiningTeam({owner=false,userId}:{owner?:boolean;userId:string}){
 const list=useQuery({queryKey:["dining-team",userId,owner],queryFn:()=>rpc<List>("list",{_owner:owner}),retry:false,refetchInterval:20000});
 const [account,setAccount]=useState(""),[name,setName]=useState(""),[role,setRole]=useState<Duty>("waiter");
 const [selected,select]=useState("");
 const [busy,setBusy]=useState(false);
 const lock=useRef(false);
 async function manage(op:string,id:string){
  if(lock.current)return;
  if(op==="invite"&&!window.confirm("Grant "+roles[role]+" access to "+name.trim()+" after acceptance? Check their account ID first: "+id))return;
  if((op==="remove"||op==="leave")&&!window.confirm("End this restaurant assignment?"))return;
  lock.current=true; setBusy(true);
  try{
   await rpc("manage",{_op:op,_id:id,_name:op==="invite"?name.trim():null,_duty:op==="invite"?role:null});
   setName("");setAccount("");select("");toast.success(op==="invite"?"Invitation sent to the staff page":"Restaurant membership updated");
  }catch{toast.error("Check the account ID, available seats and current membership.")}
  finally{await list.refetch();setBusy(false);lock.current=false;}
 }
 if(!list.isSuccess)return <div className={card}>{list.isError?<button className={control} onClick={()=>void list.refetch()}>Restaurant staff unavailable · Retry</button>:"Loading restaurant staff…"}</div>;
 const {capacity,open,members}=list.data;
 const current=members.find(m=>m.id===selected&&m.open&&m.accepted);
 return <section className={card}>
  <div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-bold"><ChefHat className="text-primary" size={20}/>{owner?"Restaurant staff":"My restaurants"}</h2>
  <button className={control} aria-label="Refresh restaurant assignments" onClick={()=>void list.refetch()}><RefreshCw size={16}/></button></div>
  {owner?<><p className="text-sm">{members.length} of {capacity} staff seats used · {open?"Service open":"Service paused"}</p>
  <p className="text-sm text-muted-foreground">Waiters confirm tables and serve meals. Kitchen staff prepare meals. Restaurant cashiers record cash after service. These roles give no retail POS access.</p>
  {!capacity?<p className="text-sm">An active restaurant plan with staff seats is required.</p>:members.length<capacity?<form className="grid gap-2 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();void manage("invite",account.trim());}}>
   <label className="text-xs font-semibold">Staff name<input required minLength={2} maxLength={60} className={control+" mt-1 w-full"} value={name} onChange={e=>setName(e.target.value)}/></label>
   <label className="text-xs font-semibold">Account ID from the staff page<input required className={control+" mt-1 w-full"} value={account} onChange={e=>setAccount(e.target.value)}/></label>
   <select className={control} aria-label="Restaurant role" value={role} onChange={e=>setRole(e.target.value as Duty)}>{Object.entries(roles).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
   <button className={primary} disabled={busy||name.trim().length<2||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(account.trim())}>Invite employee</button>
  </form>:<p className="text-sm">All seats are assigned. Remove an assignment to free a seat.</p>}</>:!members.length?<p className="text-sm text-muted-foreground">Share your account ID with your restaurant owner to receive an invitation here.</p>:null}
  {members.map(m=><article key={m.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
   <div className="min-w-0"><h3 className="break-words font-semibold">{owner?m.name:m.shop}</h3><p className="text-sm">{roles[m.duty]} · {!m.accepted?"Invited":m.open?"Active":"Service paused"}</p>{owner&&<p className="break-all text-xs text-muted-foreground">{m.employee}</p>}</div>
   <div className="flex flex-wrap gap-2">
   {!owner&&(!m.accepted?<button disabled={busy} className={primary} onClick={()=>void manage("accept",m.id)}>Accept role</button>:m.open?<button className={primary} onClick={()=>select(selected===m.id?"":m.id)}>{selected===m.id?"Close":"Open orders"}</button>:null)}
   <button className={control} disabled={busy} onClick={()=>void manage(owner?"remove":"leave",m.id)}>{owner?"Remove":m.accepted?"Leave":"Decline"}</button></div>
  </article>)}
  {!owner&&current&&<Queue key={current.id} member={current}/>}
 </section>;
}

const actions:Record<string,[string,string][]>={
 pending:[["accept","Confirm & accept"],["decline","Decline"]],accepted:[["preparing","Start preparing"]],
 preparing:[["ready","Mark ready"]],ready:[["served","Mark served"]],served:[["cash","Confirm cash received"]]
};
function Queue({member}:{member:Member}){
 const q=useQuery({queryKey:["dining-team-orders",member.id],queryFn:()=>rpc<Ticket[]>("queue",{_member:member.id}),refetchInterval:7000,retry:false,gcTime:0});
 const [busy,setBusy]=useState(false),[cash,setCash]=useState<Record<string,string>>({});
 const lock=useRef(false);
 async function act(t:Ticket,op:string,title:string){
  if(lock.current)return;
  const note=op==="accept"?"Confirm the guest is at "+t.table+" before preparing.":op==="cash"?"Have you received "+amount(t.total!)+" in cash at "+t.table+"?":title+" · "+t.table+"?";
  if(!window.confirm(note))return;
  lock.current=true;setBusy(true);
  try{await rpc("action",{_member:member.id,_id:t.id,_op:op,_amount:op==="cash"?Number(cash[t.id]):null});setCash({});toast.success("Order updated");}
  catch{toast.error("Check the refreshed order and your access before trying again.")}
  finally{await q.refetch();lock.current=false;setBusy(false);}
 }
 return <section className="space-y-3 border-t pt-4"><h3 className="font-bold">{member.shop} · {roles[member.duty]}</h3>
 {q.isError?<button className={control} onClick={()=>void q.refetch()}>Orders unavailable · Check access</button>:q.isPending?"Loading orders…":!q.data.length?<p className="text-sm">No orders waiting for you.</p>:q.data.map(t=><article key={t.id} className={card}>
 <div className="flex flex-wrap justify-between gap-2"><strong>{t.table} · {t.area}</strong><span className="text-sm font-semibold capitalize">{t.state}</span></div>
 {t.name&&<p className="text-sm">{t.name} {t.phone&&"· "+t.phone}</p>}
 <ul>{t.items.map((i,j)=><li key={j} className="py-1"><strong>{i.qty} × {i.name}</strong><div className="text-sm text-muted-foreground">{i.extras?.join(", ")}</div></li>)}</ul>
 {t.total!=null&&<p className="font-semibold">{amount(t.total)} · {t.paid?"MoMo paid":"Cash on receipt"}</p>}
 {t.state==="served"&&<label className="block text-sm">Cash received (GH₵)<input className={control+" mt-1 w-full"} inputMode="decimal" value={cash[t.id]??""} onChange={e=>setCash({...cash,[t.id]:e.target.value})}/></label>}
 <div className="flex flex-wrap gap-2">{actions[t.state]?.map(([op,title])=><button key={op} disabled={busy||(op==="cash"&&(!/^\d+(\.\d{1,2})?$/.test(cash[t.id]??"")||Number(cash[t.id])!==Number(t.total)))} className={op==="decline"?control:primary} onClick={()=>void act(t,op,title)}>{title}</button>)}</div>
 </article>)}</section>;
}
