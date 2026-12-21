import {useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {toast} from "sonner";
import {supabase} from "@/integrations/supabase/client";

const db=()=>supabase as any;
const field="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm";
const button="min-h-11 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50";
type Assignment={seller_id:string;plan_id:string;plan_name:string;table_limit:number;features:Record<string,boolean>;expires_at:string;revoked:boolean;active:boolean;updated_at:string};
type Usage={assignment:Assignment|null;tables_used:number;categories_used:number;billing_enabled:false};
type Row={seller_id:string;shop_name:string;usage:Usage};
type Plan={id:string;name:string};
const date=(value:string)=>new Date(value).toLocaleDateString("en-GH",{dateStyle:"medium",timeZone:"Africa/Accra"});
const status=(a:Assignment)=>a.revoked?"Revoked":a.active?"Active pilot":"Expired";
function UsageSummary({usage}:{usage:Usage}){
 const a=usage.assignment;
 return <div className="space-y-2 text-sm">
  {a?<><div className="flex flex-wrap items-center justify-between gap-2"><strong>{a.plan_name}</strong><span className="rounded-full bg-muted px-3 py-1 text-xs font-bold">{status(a)}</span></div>
  <p className="text-muted-foreground">Complimentary access ends {date(a.expires_at)} · No charge</p>
  <div><div className="flex justify-between gap-2 text-xs"><span>Registered tables (including inactive)</span><strong>{usage.tables_used} / {a.table_limit}</strong></div><div className="mt-1 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{width:Math.min(100,usage.tables_used/a.table_limit*100)+"%"}}/></div></div>
  <p>{usage.categories_used} dining categories · Custom pricing changes {a.active&&a.features.custom_pricing?"included":"locked"}</p>
  <p className="text-xs text-muted-foreground">Existing menus and prices remain available. New kitchen tickets still require the separate kitchen pilot.</p></>:<><p className="font-semibold">No restaurant pilot plan assigned</p><p className="text-muted-foreground">{usage.tables_used} tables · {usage.categories_used} dining categories. Existing test access is unchanged.</p></>}
 </div>;
}
export function RestaurantAssignmentSeller({sellerId}:{sellerId:string|undefined}){
 const q=useQuery({queryKey:["restaurant-assignment-self",sellerId],enabled:!!sellerId,retry:false,queryFn:async()=>{
  const {data,error}=await db().rpc("restaurant_assignment_seller_status");
  if(error)throw Error("Restaurant access unavailable");
  return data as Usage|null;
 }});
 if(!sellerId)return null;
 if(q.isLoading)return <p role="status" className="p-3 text-sm">Checking restaurant access…</p>;
 if(q.isError)return <section role="alert" className="rounded-xl border border-border bg-card p-4 text-sm">Unable to check restaurant access. <button type="button" className="font-semibold text-primary" onClick={()=>void q.refetch()}>Retry</button></section>;
 if(!q.data)return <section className="rounded-xl border border-border bg-card p-4"><h3 className="font-bold">No restaurant plan assigned</h3><p className="mt-1 text-sm text-muted-foreground">Contact Kivora to request pilot access.</p></section>;
 return <section className="space-y-3 rounded-xl border border-border bg-card p-4"><h3 className="font-bold">Your restaurant pilot access</h3><UsageSummary usage={q.data}/><p className="text-xs text-muted-foreground">Ask Kivora support for plan changes or renewal. No automatic renewal or payment is available.</p></section>;
}
export function RestaurantAssignmentAdmin({plans}:{plans:Plan[]}){
 const [input,setInput]=useState("");const [search,setSearch]=useState("");
 const q=useQuery({queryKey:["restaurant-assignment-admin",search],enabled:search.length>=2,retry:false,queryFn:async()=>{
  const {data,error}=await db().rpc("restaurant_assignment_admin_find",{_search:search});
  if(error||!Array.isArray(data))throw Error("Cannot load restaurants");
  return data as Row[];
 }});
 return <section className="space-y-3 rounded-xl border border-border bg-card p-4">
  <div><h3 className="font-bold">Complimentary restaurant pilot access</h3><p className="mt-1 text-sm text-muted-foreground">Assign, replace or revoke a time-limited plan for an approved food seller. Assignments snapshot current table and feature limits and never charge money or enable kitchen or payment pilots.</p></div>
  <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();const s=input.trim();if(s===search)void q.refetch();else setSearch(s);}}><input className={field+" flex-1 min-w-[180px]"} aria-label="Restaurant shop name or seller ID" placeholder="Search restaurant or seller ID" maxLength={100} value={input} onChange={e=>setInput(e.target.value)}/><button className={button} disabled={input.trim().length<2}>Search</button></form>
  {q.isError?<p role="alert" className="text-sm text-destructive">Could not load access. Confirm the assignment SQL migration and admin access. <button className="underline" onClick={()=>void q.refetch()}>Retry</button></p>:q.isFetching?<p className="text-sm">Searching…</p>:search&&q.data?.length===0?<p className="text-sm text-muted-foreground">No approved restaurants found.</p>:q.data?.map(r=><AssignmentEditor key={r.seller_id+":"+(r.usage.assignment?.updated_at??"none")} row={r} plans={plans} refresh={()=>q.refetch()}/>)}
  {q.data?.length===25?<p className="text-xs text-muted-foreground">Showing first 25 results. Narrow your search if needed.</p>:null}
 </section>;
}
function AssignmentEditor({row,plans,refresh}:{row:Row;plans:Plan[];refresh:()=>Promise<unknown>}){
 const a=row.usage.assignment;const [plan,setPlan]=useState(a?.plan_id??"starter");
 const [days,setDays]=useState("30");const [busy,setBusy]=useState(false);const lock=useRef(false);
 const valid=/^\d+$/.test(days)&&Number(days)>=1&&Number(days)<=90&&plans.some(p=>p.id===plan);
 async function save(revoke:boolean){
  if(lock.current||(!revoke&&!valid))return;
  if(!window.confirm(revoke?"Revoke this pilot assignment? Existing menus and recorded tickets are retained.":"Grant or replace complimentary access for "+days+" days from now? No charge or kitchen pilot activation."))return;
  lock.current=true;setBusy(true);
  try{const {data,error}=await db().rpc("restaurant_assignment_admin_set",{_seller:row.seller_id,_plan:revoke?null:plan,_days:revoke?null:Number(days),_version:a?.updated_at??null,_revoke:revoke});
   if(error||!data)throw Error("Unable to save access. Refresh and review the assignment.");toast.success(revoke?"Pilot access revoked":"Pilot access saved");await refresh();
  }catch(e){toast.error(e instanceof Error?e.message:"Unable to save access");}
  finally{lock.current=false;setBusy(false);}
 }
 return <article className="space-y-3 rounded-lg border border-border p-3"><h4 className="font-bold">{row.shop_name}</h4><UsageSummary usage={row.usage}/><div className="grid gap-2 sm:grid-cols-2"><label className="text-xs font-semibold">Plan<select className={field} value={plan} onChange={e=>setPlan(e.target.value)} disabled={busy}>{plans.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className="text-xs font-semibold">Access days (1–90)<input className={field} value={days} onChange={e=>setDays(e.target.value)} inputMode="numeric" disabled={busy}/></label></div><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy||!valid} onClick={()=>void save(false)}>{busy?"Saving…":a?"Replace / renew access":"Grant access"}</button>{a&&!a.revoked?<button type="button" className="min-h-11 rounded-lg border border-destructive px-4 text-sm font-bold text-destructive" disabled={busy} onClick={()=>void save(true)}>Revoke</button>:null}</div></article>;
}
