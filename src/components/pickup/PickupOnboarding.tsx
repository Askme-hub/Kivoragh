import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2, Clock3, MapPin, PackageCheck, Plus, RefreshCw, ShieldCheck, AlertCircle, LogOut, Handshake, MessageCircle, Settings2, ArrowLeft, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { PickupAgreements } from "@/components/pickup/PickupAgreements";
import { PickupInbox } from "@/components/pickup/PickupInbox";
import { PickupInviteAcceptance, PickupStationStaff } from "@/components/pickup/PickupStationStaff";
import { ApprovedStationTools } from "@/components/pickup/ApprovedStationTools";
import { Button } from "@/components/ui/button";

type Station = Database["public"]["Tables"]["pickup_stations"]["Row"];
const days = ["mon","tue","wed","thu","fri","sat","sun"] as const;
const services = [
  ["parcel_collection","Parcel collection"],
  ["seller_dropoff","Seller drop-off"],
  ["returns_dropoff","Return drop-off"],
  ["cod_collection","Cash-on-delivery handling"],
] as const;
const regions = ["Ahafo","Ashanti","Bono","Bono East","Central","Eastern","Greater Accra","North East","Northern","Oti","Savannah","Upper East","Upper West","Volta","Western","Western North"];
const field = "mt-1.5 min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm";
const panel = "rounded-2xl border border-border bg-card p-4 sm:p-6";
const label = "block min-w-0 text-sm font-medium";
const statusText: Record<string,string> = {draft:"Draft",pending_review:"Awaiting review",approved:"Approved",rejected:"Changes required",suspended:"Suspended"};
function message(e: unknown) { return typeof e==="object" && e && "message" in e ? String(e.message) : "Something went wrong. Please try again."; }
export function StationStatus({status}:{status:string}) {
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${status==="approved"?"bg-emerald-500/15 text-emerald-700 dark:text-emerald-300":status==="suspended"||status==="rejected"?"bg-destructive/10 text-destructive":"bg-muted text-muted-foreground"}`}>{status==="approved"?<CheckCircle2 size={14}/>:<Clock3 size={14}/>} {statusText[status]??status}</span>;
}

function ApplicationForm({station,onDone,onCancel}:{station?:Station;onDone:()=>Promise<void>;onCancel:()=>void}) {
  const [working,setWorking]=useState(false);
  const [error,setError]=useState("");
  const [savedId,setSavedId]=useState<string|null>(station?.id??null);
  const [operating,setOperating]=useState<string[]>(station?.operating_days??[]);
  const [selected,setSelected]=useState<string[]>(station?.collection_services??["parcel_collection"]);
  const existingHours = station?.opening_hours && typeof station.opening_hours==="object" && !Array.isArray(station.opening_hours) ? station.opening_hours as Record<string,Json|undefined> : {};
  const [hours,setHours]=useState<Record<string,string>>(()=>Object.fromEntries(days.map(d=>[d,typeof existingHours[d]==="string"?existingHours[d]:"08:00-18:00"])));
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(working)return;
    const submitter=(event.nativeEvent as SubmitEvent).submitter;
    const submit=submitter?.getAttribute("value")==="submit";
    const f=new FormData(event.currentTarget);
    const get=(key:string)=>String(f.get(key)??"").trim();
    const opening_hours=Object.fromEntries(operating.map(d=>[d,hours[d]]));
    if(submit && (!operating.length||!selected.length)){setError("Choose operating days and services before submitting.");return;}
    if(operating.some(d=>!/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(hours[d]??"")||hours[d].slice(0,5)>=hours[d].slice(6))){setError("Use valid same-day opening hours, e.g. 08:00-18:00.");return;}
    if((get("latitude")==="")!==(get("longitude")==="")){setError("Enter both map coordinates or leave both blank.");return;}
    setWorking(true);setError("");
    try{
      const data:Json={business_name:get("business_name"),contact_phone:get("contact_phone"),alt_phone:get("alt_phone"),email:get("email"),region:get("region"),district:get("district"),town:get("town"),community:get("community"),physical_address:get("physical_address"),ghanapost_gps:get("ghanapost_gps").toUpperCase(),latitude:get("latitude")===""?null:Number(get("latitude")),longitude:get("longitude")===""?null:Number(get("longitude")),logo_url:station?.logo_url??null,photo_urls:station?.photo_urls??[],opening_hours,operating_days:operating,max_parcel_capacity:Number(get("max_parcel_capacity")),collection_services:selected};
      // The generated RPC type omits nullable arguments; the SQL explicitly accepts NULL for new drafts.
      const r=await supabase.rpc("pickup_save_application",{_station_id:savedId as string,_data:data});
      if(r.error)throw r.error;
      if(!r.data)throw new Error("No application ID returned");
      setSavedId(r.data);
      if(submit){const s=await supabase.rpc("pickup_submit_application",{_station_id:r.data});if(s.error)throw s.error;}
      await onDone();
    }catch(e){setError(message(e));}finally{setWorking(false);}
  }
  return <form onSubmit={save} className={panel+" space-y-5"}>
    <div><h2 className="font-display text-xl font-bold">{station?"Edit station application":"Register a pickup station"}</h2><p className="mt-1 text-sm text-muted-foreground">Enter your real business location and available services. Kivora reviews every application before approval.</p></div>
    <fieldset disabled={working} className="space-y-5 disabled:opacity-70">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Business name<input className={field} name="business_name" required minLength={2} maxLength={120} defaultValue={station?.business_name} /></label>
        <label className={label}>Business phone<input className={field} name="contact_phone" type="tel" pattern="0[0-9]{9}" title="10-digit Ghana phone number starting with 0" required defaultValue={station?.contact_phone}/></label>
        <label className={label}>Alternative phone (optional)<input className={field} name="alt_phone" type="tel" pattern="0[0-9]{9}" defaultValue={station?.alt_phone??""}/></label>
        <label className={label}>Business email (optional)<input className={field} name="email" type="email" defaultValue={station?.email??""}/></label>
        <label className={label}>Region<select className={field} name="region" required defaultValue={station?.region??""}><option value="">Choose region</option>{station?.region&&!regions.includes(station.region)&&<option>{station.region}</option>}{regions.map(r=><option key={r}>{r}</option>)}</select></label>
        <label className={label}>District<input className={field} name="district" required minLength={2} maxLength={80} defaultValue={station?.district}/></label>
        <label className={label}>Town<input className={field} name="town" required minLength={2} maxLength={80} defaultValue={station?.town}/></label>
        <label className={label}>Community (optional)<input className={field} name="community" maxLength={80} defaultValue={station?.community??""}/></label>
        <label className={label+" sm:col-span-2"}>Physical business address<textarea className={field} name="physical_address" required minLength={3} maxLength={300} defaultValue={station?.physical_address}/></label>
        <label className={label}>GhanaPost GPS (optional)<input className={field} name="ghanapost_gps" placeholder="AA-123-4567" defaultValue={station?.ghanapost_gps??""}/></label>
        <label className={label}>Maximum parcel capacity<input className={field} name="max_parcel_capacity" type="number" required min={1} max={100000} step={1} defaultValue={station?.max_parcel_capacity??50}/></label>
        <label className={label}>Latitude (optional)<input className={field} name="latitude" type="number" step="any" min={4} max={12} defaultValue={station?.latitude??""}/></label>
        <label className={label}>Longitude (optional)<input className={field} name="longitude" type="number" step="any" min={-4} max={2} defaultValue={station?.longitude??""}/></label>
      </div>
      <div className="border-t border-border pt-4"><h3 className="font-semibold">Operating days and hours</h3><p className="text-xs text-muted-foreground mt-1">Use 24-hour time, for example 08:00-18:00.</p><div className="mt-3 grid gap-2 sm:grid-cols-2">{days.map(d=><div key={d} className="flex items-center gap-2 rounded-xl border border-border px-3 py-2"><label className="flex items-center gap-2 text-sm capitalize"><input type="checkbox" checked={operating.includes(d)} onChange={e=>setOperating(old=>e.target.checked?[...old,d]:old.filter(x=>x!==d))}/>{d}</label>{operating.includes(d)&&<input aria-label={d+" hours"} className="min-w-0 w-full rounded-lg border border-input bg-background px-2 py-2 text-sm" value={hours[d]} onChange={e=>setHours(old=>({...old,[d]:e.target.value}))}/>}</div>)}</div></div>
      <div className="border-t border-border pt-4"><h3 className="font-semibold">Collection services</h3><div className="mt-3 grid gap-2 sm:grid-cols-2">{services.map(([value,name])=><label key={value} className="flex min-h-11 items-center gap-2 rounded-xl border border-border p-3 text-sm"><input type="checkbox" checked={selected.includes(value)} onChange={e=>setSelected(old=>e.target.checked?[...old,value]:old.filter(x=>x!==value))}/>{name}</label>)}</div><p className="mt-2 text-xs text-muted-foreground">Selecting a service does not enable live COD or customer checkout.</p></div>
    </fieldset>
    {error&&<p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2"><Button disabled={working} type="submit" value="submit">{working?"Saving…":"Submit for review"}</Button><Button disabled={working} type="submit" value="draft" variant="outline">Save draft</Button><Button disabled={working} type="button" variant="ghost" onClick={onCancel}>Cancel</Button></div>
  </form>;
}

export function PickupOnboarding({userId}:{userId:string}) {
  const qc=useQueryClient();
  const q=useQuery({queryKey:["pickup-own-stations",userId],queryFn:async()=>{
    const {data,error}=await supabase.from("pickup_stations").select("*").eq("owner_user_id",userId).order("created_at",{ascending:false});
    if(error)throw error;return data??[];
  },refetchInterval:30000});
  const membership=useQuery({queryKey:["pickup-my-memberships",userId],queryFn:async()=>{
    const {data,error}=await supabase.from("pickup_station_members").select("id,station_id,display_name,role,status").eq("user_id",userId);
    if(error)throw error;return data??[];
  },refetchInterval:30000});
  const [selectedStation,setSelectedStation]=useState<string|null>(null);
  const [stationTab,setStationTab]=useState<"profile"|"agreements"|"messages"|"team">("profile");
  const [editing,setEditing]=useState<Station|"new"|null>(null);
  const [signingOut,setSigningOut]=useState(false);
  const [error,setError]=useState("");
  const stations=q.data??[];
  const assigned=useQuery({queryKey:["pickup-assigned-stations",userId],enabled:membership.isSuccess,queryFn:async()=>{
    const ids=(membership.data??[]).filter(m=>m.status==="active"&&m.role!=="owner").map(m=>m.station_id);
    if(!ids.length)return [];
    const r=await supabase.from("pickup_stations").select("*").in("id",ids).eq("status","approved");
    if(r.error)throw r.error;return r.data??[];
  },refetchInterval:15000});
  const ownStation=q.isSuccess?stations.find(s=>s.id===selectedStation&&s.status==="approved"):undefined;
  const activeMembership=membership.isSuccess?membership.data.find(m=>m.station_id===selectedStation&&m.status==="active"):undefined;
  const assignedStation=assigned.isSuccess&&activeMembership?assigned.data.find(s=>s.id===selectedStation):undefined;
  const activeStation=ownStation??assignedStation;
  const workspaceRole=ownStation?"owner":activeMembership?.role;
  const commercial=workspaceRole==="owner"||workspaceRole==="manager";
  const open=stations.some(s=>s.status==="draft"||s.status==="pending_review");
  async function signOut(){setSigningOut(true);setError("");try{const r=await supabase.auth.signOut({scope:"local"});if(r.error)throw r.error;}catch(e){setError(message(e));}finally{setSigningOut(false);}}
  return <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6 sm:px-6">
    <header className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><img src="/portal-brand/pickup-192-v2.png" alt="" className="size-12 rounded-xl"/><div><h1 className="font-display text-xl font-bold">Kivora Pickup</h1><p className="text-xs text-muted-foreground">Partner workspace</p></div></div><Button variant="outline" disabled={signingOut} onClick={()=>void signOut()}><LogOut size={16}/> Sign out</Button></header>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    <PickupInviteAcceptance userId={userId}/>
    {activeStation?<section className="space-y-4">
      <div className="rounded-3xl bg-[#14532d] p-5 text-white sm:p-7"><button type="button" className="mb-4 flex min-h-10 items-center gap-2 text-sm font-semibold text-emerald-100" onClick={()=>setSelectedStation(null)}><ArrowLeft size={17}/> All stations</button><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs font-bold tracking-wider text-emerald-200">{activeStation.station_code} · APPROVED COLLECTION POINT</p><h2 className="mt-2 break-words font-display text-2xl font-bold sm:text-3xl">{activeStation.business_name}</h2><p className="mt-1 text-sm text-emerald-100">{activeStation.town}, {activeStation.region}</p></div><ShieldCheck size={32}/></div></div>
      {commercial&&<nav aria-label="Station workspace" className="grid grid-cols-2 gap-1 rounded-2xl border border-border bg-card p-1.5 sm:grid-cols-4">{([{id:"profile",title:"Listing & branding",icon:Settings2},{id:"agreements",title:"Agreements",icon:Handshake},{id:"messages",title:"Messages",icon:MessageCircle},{id:"team",title:"Team",icon:Users}] as const).filter(t=>t.id!=="profile"||workspaceRole==="owner").map(({id,title,icon:Icon})=><button key={id} type="button" aria-pressed={stationTab===id} onClick={()=>setStationTab(id)} className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-xs font-bold sm:flex-row sm:gap-2 sm:text-sm ${stationTab===id?"bg-primary text-primary-foreground":"text-muted-foreground hover:bg-muted"}`}><Icon size={17}/>{title}</button>)}</nav>}
      {stationTab==="profile"&&workspaceRole==="owner"&&<ApprovedStationTools key={activeStation.id} station={activeStation}/>}
      {stationTab==="agreements"&&commercial&&<PickupAgreements key={activeStation.id} userId={userId} side="station" stationId={activeStation.id} stationName={activeStation.business_name}/>}
      {stationTab==="messages"&&commercial&&<PickupInbox key={activeStation.id} userId={userId} side="station" stationId={activeStation.id}/>}
      {stationTab==="team"&&commercial&&<PickupStationStaff key={activeStation.id} userId={userId} stationId={activeStation.id} role={workspaceRole==="owner"?"owner":"manager"}/>}
      {!commercial&&<div className={panel}><h3 className="font-bold">Collection agent workspace</h3><p className="mt-2 text-sm text-muted-foreground">Your station membership is active. Parcel receipt and collection tools are not available yet.</p></div>}
    </section>:<><section className="rounded-3xl bg-[#14532d] p-5 text-white sm:p-7"><p className="flex items-center gap-2 text-xs font-bold tracking-wider text-emerald-200"><ShieldCheck size={17}/> PICKUP PARTNER NETWORK</p><h2 className="mt-3 font-display text-2xl font-bold sm:text-3xl">Become a trusted collection point</h2><p className="mt-2 max-w-xl text-sm text-emerald-100">Register your business, track approval, and prepare to serve Kivora sellers and customers.</p></section>
    {q.isPending?<div role="status" className="grid gap-3 sm:grid-cols-2">{[0,1].map(i=><div key={i} className="h-32 animate-pulse rounded-2xl bg-muted"/>)}<span className="sr-only">Loading stations</span></div>:q.isError?<div role="alert" className={panel}><AlertCircle size={20}/><p className="my-2 text-sm">Could not load your applications.</p><Button onClick={()=>void q.refetch()}>Retry</Button></div>:<>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-lg font-bold">My stations</h2><div className="flex gap-2"><Button variant="outline" size="icon" aria-label="Refresh stations" onClick={()=>void q.refetch()}><RefreshCw size={16} className={q.isFetching?"animate-spin":""}/></Button>{!open&&!editing&&<Button onClick={()=>setEditing("new")}><Plus size={16}/> New station</Button>}</div></div>
      {editing&&<ApplicationForm key={editing==="new"?"new":editing.id} station={editing==="new"?undefined:editing} onDone={async()=>{await qc.invalidateQueries({queryKey:["pickup-own-stations",userId]});setEditing(null);}} onCancel={()=>{setEditing(null);void q.refetch();}}/>}
      {!stations.length&&!editing&&<div className={panel+" text-center"}><Building2 className="mx-auto text-primary" size={35}/><h3 className="mt-3 font-bold">No registered stations yet</h3><p className="my-2 text-sm text-muted-foreground">Start with a station application. Approval is required before becoming a pickup partner.</p><Button onClick={()=>setEditing("new")}>Register my station</Button></div>}
      <div className="grid gap-3 md:grid-cols-2">{stations.map(s=><article className={panel+" space-y-3"} key={s.id}><div className="flex flex-wrap items-start justify-between gap-2"><PackageCheck className="text-primary" size={26}/><StationStatus status={s.status}/></div><div><p className="text-xs font-semibold text-muted-foreground">{s.station_code}</p><h3 className="break-words text-lg font-bold">{s.business_name}</h3><p className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin size={15}/>{s.town}, {s.region}</p></div>{s.status==="pending_review"&&<p className="text-sm text-muted-foreground">Your application is awaiting Kivora's review.</p>}{s.status==="rejected"&&<p className="text-sm text-destructive">{s.review_reason??"Review required"}</p>}{s.status==="suspended"&&<p className="text-sm text-destructive">{s.suspension_reason??"Station operations are suspended."}</p>}{s.status==="approved"&&<Button className="w-full" onClick={()=>{setSelectedStation(s.id);setStationTab("profile");}}>Open station workspace</Button>}{!editing&&(s.status==="draft"||s.status==="rejected"&&!open)&&<Button variant="outline" onClick={()=>setEditing(s)}>Edit application</Button>}</article>)}</div>
    </>}</>}
    <section className={panel}><h2 className="font-semibold">Assigned staff memberships</h2><p className="mt-2 break-all text-xs text-muted-foreground">Your account ID: {userId}</p>{assigned.isError&&<button className="text-sm text-primary" onClick={()=>void assigned.refetch()}>Retry assigned stations</button>}{membership.isPending?<p className="mt-2 text-sm text-muted-foreground">Loading…</p>:membership.isError?<button className="mt-2 text-sm text-primary" onClick={()=>void membership.refetch()}>Could not load memberships. Retry</button>:<div className="mt-3 space-y-2">{(membership.data??[]).filter(m=>m.role!=="owner").map(m=><div key={m.id} className="rounded-xl border border-border p-3 text-sm"><p className="font-semibold">{m.display_name}</p><p className="text-muted-foreground">{m.role.replaceAll("_"," ")} · {m.status}</p>{m.status==="active"&&assigned.isSuccess&&assigned.data.some(s=>s.id===m.station_id)&&<Button className="mt-2" variant="outline" onClick={()=>{setSelectedStation(m.station_id);setStationTab("team");}}>Open assigned station</Button>}</div>)}{!(membership.data??[]).some(m=>m.role!=="owner")&&<p className="text-sm text-muted-foreground">No staff assignments.</p>}</div>}</section>
  </div>;
}
