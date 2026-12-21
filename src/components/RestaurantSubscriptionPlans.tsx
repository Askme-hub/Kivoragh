import {useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {ChefHat,Save} from "lucide-react";
import {toast} from "sonner";
import {supabase} from "@/integrations/supabase/client";
import {RestaurantAssignmentAdmin,RestaurantAssignmentSeller} from "./RestaurantPlanAssignments";

const db=()=>supabase as any;
const money=(n:number)=>"GH₵ "+Number(n).toLocaleString("en-GH",{maximumFractionDigits:2});
const field="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm";
const button="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50";
const flags={guest_ordering:"Guest ordering",kitchen:"Kitchen dashboard",momo:"Mobile Money checkout",custom_pricing:"Custom dining-category pricing",reports:"Sales reports",pos:"POS integration",loyalty:"Customer loyalty"} as const;
type Feature=keyof typeof flags;
type Plan={id:string;name:string;monthly_price:number;yearly_price:number|null;trial_days:number;table_limit:number;staff_limit:number;branch_limit:number;sms_allowance:number;features:Record<Feature,boolean>;preview_visible:boolean;updated_at:string};
export function RestaurantPlanAdmin(){
 const q=useQuery({queryKey:["restaurant-plan-admin"],queryFn:async()=>{
  const {data,error}=await db().rpc("restaurant_plan_admin_list");
  if(error||!Array.isArray(data))throw Error("Restaurant plan drafts unavailable");
  return data as Plan[];
 },retry:false});
 return <section className="space-y-3">
  <div className="rounded-xl border border-border bg-card p-4 text-sm"><p className="font-semibold">Draft plans · Self-enrollment and billing disabled</p><p className="mt-1 text-muted-foreground">Configure proposed Dine-In subscriptions separately from marketplace plans. Preview visibility is not enrollment, payment, or an entitlement. Complimentary pilot access is managed separately. Existing seller subscriptions, commissions and limits are unchanged.</p></div>
  <RestaurantAssignmentAdmin plans={q.data??[]}/>
  <details className="rounded-xl border border-border bg-card p-4"><summary className="cursor-pointer font-bold">Manage plan prices and features</summary><div className="mt-4">
  {q.isLoading?<p className="text-sm">Loading restaurant plans…</p>:q.isError?<div className="rounded-xl border border-border bg-card p-4 text-sm"><p>Restaurant plans unavailable. Confirm the SQL migration and admin access.</p><button type="button" className="mt-2 min-h-11 font-bold text-primary" onClick={()=>void q.refetch()}>Retry</button></div>:<div className="grid gap-4 md:grid-cols-2">{q.data?.map(p=><PlanDraft key={p.id+":"+p.updated_at} plan={p} refresh={()=>q.refetch()}/>)}</div>}
  </div></details>
 </section>;
}
function PlanDraft({plan,refresh}:{plan:Plan;refresh:()=>Promise<unknown>}){
 const [name,setName]=useState(plan.name);
 const [monthly,setMonthly]=useState(String(plan.monthly_price));
 const [yearly,setYearly]=useState(plan.yearly_price==null?"":String(plan.yearly_price));
 const [trial,setTrial]=useState(String(plan.trial_days));
 const [tables,setTables]=useState(String(plan.table_limit));
 const [staff,setStaff]=useState(String(plan.staff_limit));
 const [branches,setBranches]=useState(String(plan.branch_limit));
 const [sms,setSms]=useState(String(plan.sms_allowance));
 const [features,setFeatures]=useState(plan.features);
 const [preview,setPreview]=useState(plan.preview_visible);
 const [busy,setBusy]=useState(false);const lock=useRef(false);
 const free=plan.id==="starter";
 const amount=(v:string)=>/^\d+(\.\d{1,2})?$/.test(v)&&Number.isFinite(Number(v));
 const integer=(v:string,min:number,max:number)=>/^\d+$/.test(v)&&Number(v)>=min&&Number(v)<=max;
 const valid=name.trim().length>0&&name.trim().length<=50&&amount(monthly)&&Number(monthly)<=10000&&
  (free?Number(monthly)===0:Number(monthly)>0)&&(!yearly||(amount(yearly)&&Number(yearly)<=120000&&(free?Number(yearly)===0:Number(yearly)>0)))&&
  integer(trial,0,90)&&(!free||Number(trial)===0)&&integer(tables,1,200)&&integer(staff,0,100)&&integer(branches,1,20)&&integer(sms,0,10000);
 async function save(){
  if(lock.current||!valid)return;
  if(preview&&!plan.preview_visible&&!window.confirm("Show this draft price to approved food sellers? Enrollment and payments remain disabled."))return;
  lock.current=true;setBusy(true);
  try{
   const {data,error}=await db().rpc("restaurant_plan_admin_save",{_id:plan.id,_version:plan.updated_at,_name:name.trim(),_monthly:Number(monthly),_yearly:yearly?Number(yearly):null,_trial:Number(trial),_tables:Number(tables),_staff:Number(staff),_branches:Number(branches),_sms:Number(sms),_features:features,_preview:preview});
   if(error||!data)throw Error("Could not save. Review the fields and refresh before retrying.");
   toast.success("Restaurant plan draft saved");await refresh();
  }catch(e){toast.error(e instanceof Error?e.message:"Could not save plan");}
  finally{lock.current=false;setBusy(false);}
 }
 return <article className="space-y-3 rounded-xl border border-border bg-card p-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold capitalize">{plan.id} plan</h3><span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold">{plan.preview_visible?"Preview visible":"Private draft"}</span></div>
  <label className="block text-xs font-semibold">Plan name<input className={field} value={name} maxLength={50} onChange={e=>setName(e.target.value)} disabled={busy}/></label>
  <div className="grid grid-cols-2 gap-2">
   <label className="text-xs font-semibold">Monthly price (GH₵)<input className={field} inputMode="decimal" value={monthly} onChange={e=>setMonthly(e.target.value)} disabled={busy||free}/></label>
   <label className="text-xs font-semibold">Yearly price (optional)<input className={field} inputMode="decimal" value={yearly} placeholder="Not set" onChange={e=>setYearly(e.target.value)} disabled={busy}/></label>
   <label className="text-xs font-semibold">Trial days<input className={field} inputMode="numeric" value={trial} onChange={e=>setTrial(e.target.value)} disabled={busy||free}/></label>
   <label className="text-xs font-semibold">Tables per location<input className={field} inputMode="numeric" value={tables} onChange={e=>setTables(e.target.value)} disabled={busy}/></label>
   <label className="text-xs font-semibold">Additional staff<input className={field} inputMode="numeric" value={staff} onChange={e=>setStaff(e.target.value)} disabled={busy}/></label>
   <label className="text-xs font-semibold">Locations<input className={field} inputMode="numeric" value={branches} onChange={e=>setBranches(e.target.value)} disabled={busy}/></label>
   <label className="text-xs font-semibold">Monthly SMS allowance<input className={field} inputMode="numeric" value={sms} onChange={e=>setSms(e.target.value)} disabled={busy}/></label>
  </div>
  <fieldset className="space-y-2"><legend className="text-xs font-bold">Proposed features (not active)</legend>{(Object.keys(flags) as Feature[]).map(f=><label key={f} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!features[f]} onChange={e=>setFeatures({...features,[f]:e.target.checked})} disabled={busy}/>{flags[f]}</label>)}</fieldset>
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={preview} onChange={e=>setPreview(e.target.checked)} disabled={busy}/> Allow approved food sellers to preview this draft</label>
  <button type="button" className={button+" w-full"} disabled={busy||!valid} onClick={()=>void save()}><Save size={16}/> {busy?"Saving…":"Save draft"}</button>
  {!valid?<p className="text-xs text-destructive">Review the price, name and numeric limits.</p>:null}
 </article>;
}
export function RestaurantPlanSellerPreview({sellerId}:{sellerId:string|undefined}){
 const q=useQuery({queryKey:["restaurant-plan-preview",sellerId],enabled:!!sellerId,retry:false,queryFn:async()=>{
  const {data,error}=await db().rpc("restaurant_plan_seller_preview");
  if(error)throw Error("Restaurant plan preview unavailable");
  return data as {eligible:boolean;enrollment_enabled:false;plans:Plan[]};
 }});
 if(q.isLoading)return <p role="status" className="p-4 text-sm">Loading restaurant subscription…</p>;
 if(q.isError)return <section role="alert" className="rounded-xl border border-border bg-card p-4 text-sm">Restaurant plans could not be loaded. <button type="button" className="font-semibold text-primary" onClick={()=>void q.refetch()}>Retry</button></section>;
 if(!q.data?.eligible)return <section className="rounded-xl border border-border bg-card p-4"><h2 className="font-bold">Restaurant plans</h2><p className="mt-2 text-sm text-muted-foreground">Available to approved food sellers. Enable Food &amp; groceries in Shop profile to get started.</p></section>;
 return <div className="space-y-3"><RestaurantAssignmentSeller sellerId={sellerId}/><section className="space-y-3 rounded-xl border border-border bg-card p-4">
  <div className="flex items-center gap-2"><ChefHat className="text-primary" size={22}/><h2 className="font-bold">Restaurant subscriptions · Coming soon</h2></div>
  <p className="text-sm text-muted-foreground">Plans for table menus, kitchen management and restaurant services. Your current marketplace subscription stays unchanged. These are proposals only; no purchase is available.</p>
  {q.data.plans.length?<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{q.data.plans.map(p=><article key={p.id} className="space-y-2 rounded-xl border border-border p-3"><h3 className="font-bold">{p.name}</h3><p className="text-lg font-bold text-primary">{money(p.monthly_price)}<span className="text-xs font-normal text-muted-foreground"> / month</span></p>{p.yearly_price!=null?<p className="text-xs">{money(p.yearly_price)} / year</p>:null}{p.trial_days>0?<p className="text-xs">Proposed {p.trial_days}-day trial</p>:null}<ul className="space-y-1 text-xs text-muted-foreground"><li>{p.table_limit} tables per location</li><li>{p.staff_limit} additional staff</li><li>{p.branch_limit} location(s)</li><li>{p.sms_allowance} SMS / month</li>{(Object.keys(flags) as Feature[]).filter(f=>p.features[f]).map(f=><li key={f}>{flags[f]}</li>)}</ul></article>)}</div>:<p className="text-xs text-muted-foreground">Plan prices have not been published for preview yet. Your restaurant access is shown above.</p>}
 </section></div>;
}
