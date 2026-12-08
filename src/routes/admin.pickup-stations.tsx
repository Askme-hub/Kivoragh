import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, RefreshCw, ShieldCheck, MapPin, Settings2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, useIsAdmin } from "@/hooks/use-auth";
import { pickupDb, pickupError } from "@/components/pickup/ApprovedStationTools";
import { PickupTransportSettlement } from "@/components/pickup/PickupTransportSettlement";
import { PickupStationWallet } from "@/components/pickup/PickupStationWallet";
import { StationStatus } from "@/components/pickup/PickupOnboarding";
import { Button } from "@/components/ui/button";
import type { Database } from "@/integrations/supabase/types";

export const Route=createFileRoute("/admin/pickup-stations")({
  component:PickupAdmin,
  head:()=>({meta:[{title:"Pickup Station Approvals — Kivora Control"},{name:"robots",content:"noindex, nofollow"}]})
});
type Station=Database["public"]["Tables"]["pickup_stations"]["Row"];
const pageSize=25;
const tabs=[["pending_review","Pending review"],["approved","Approved"],["rejected","Rejected"],["suspended","Suspended"]] as const;
function PickupAdmin(){
  const {user}=useAuth();const admin=useIsAdmin(user);
  const [filter,setFilter]=useState<string>("pending_review");
  const [page,setPage]=useState(0);
  const q=useQuery({queryKey:["pickup-admin-stations",user?.id,filter,page],enabled:!!user&&admin.data===true,queryFn:async()=>{
    const r=await supabase.from("pickup_stations").select("*",{count:"exact"}).eq("status",filter).order("created_at",{ascending:false}).order("id").range(page*pageSize,(page+1)*pageSize-1);
    if(r.error)throw r.error;return {rows:r.data??[],count:r.count??0};
  }});
  if(admin.isPending)return <p className="p-6 text-sm">Checking administrator access…</p>;
  if(admin.data!==true)return <p role="alert" className="p-6">Administrator access required.</p>;
  return <div className="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:px-6">
    <section className="rounded-3xl bg-[#172554] p-5 text-white sm:p-7"><p className="flex items-center gap-2 text-xs font-bold tracking-wide text-blue-200"><ShieldCheck size={17}/> KIVORA CONTROL</p><h1 className="mt-2 font-display text-2xl font-bold">Pickup station approvals</h1><p className="mt-2 text-sm text-blue-100">Verify business identity, location and service readiness before activating a collection point.</p></section>
    <PickupPolicyPanel userId={user!.id}/>
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap gap-2">{tabs.map(([value,name])=><Button key={value} variant={filter===value?"default":"outline"} size="sm" aria-pressed={filter===value} onClick={()=>{setFilter(value);setPage(0);}}>{name}</Button>)}</div><Button variant="outline" size="icon" aria-label="Refresh applications" onClick={()=>void q.refetch()}><RefreshCw size={16} className={q.isFetching?"animate-spin":""}/></Button></div>
    {q.isPending?<div role="status" className="h-40 animate-pulse rounded-2xl bg-muted"><span className="sr-only">Loading applications</span></div>:q.isError?<div role="alert" className="rounded-2xl border border-border bg-card p-5">Could not load applications. <Button onClick={()=>void q.refetch()}>Retry</Button></div>:<>
      <p className="text-sm text-muted-foreground">{q.data?.count??0} applications in this status</p>
      {!q.data?.rows.length&&<div className="rounded-2xl border border-border bg-card p-8 text-center"><Building2 className="mx-auto text-muted-foreground" size={32}/><p className="mt-2 font-semibold">No applications here</p></div>}
      <div className="space-y-3">{q.data?.rows.map(st=><StationReview key={st.id+st.status} station={st} userId={user!.id}/>)}</div>
      <div className="flex items-center justify-between gap-2"><Button variant="outline" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-sm">Page {page+1}</span><Button variant="outline" disabled={(page+1)*pageSize>=(q.data?.count??0)} onClick={()=>setPage(p=>p+1)}>Next</Button></div>
    </>}
  </div>;
}
function StationReview({station:s,userId}:{station:Station;userId:string}){
  const qc=useQueryClient();
  const [expanded,setExpanded]=useState(false);
  const [reason,setReason]=useState("");
  const [checked,setChecked]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const log=useQuery({queryKey:["pickup-admin-log",s.id],enabled:expanded,queryFn:async()=>{
    const r=await supabase.from("pickup_station_admin_log").select("id,action,old_status,new_status,reason,created_at").eq("station_id",s.id).order("created_at",{ascending:false}).limit(50);
    if(r.error)throw r.error;return r.data??[];
  }});
  async function decide(action:string){
    if(busy)return;
    if((action==="approve"||action==="reactivate")&&!checked){setError("Confirm that you have verified the station's eligibility.");return;}
    if((action==="reject"||action==="suspend")&&reason.trim().length<5){setError("Enter a review reason of at least five characters.");return;}
    if(!window.confirm(action.charAt(0).toUpperCase()+action.slice(1)+" "+s.business_name+"?"))return;
    setBusy(true);setError("");
    try{const r=await supabase.rpc("pickup_admin_review",{_station_id:s.id,_action:action,_reason:reason.trim()||undefined});if(r.error)throw r.error;
      await Promise.all([qc.invalidateQueries({queryKey:["pickup-admin-stations"]}),qc.invalidateQueries({queryKey:["pickup-admin-log",s.id]}),qc.invalidateQueries({queryKey:["admin-nav-counts"]}),qc.invalidateQueries({queryKey:["admin-overview"]})]);
    }catch(e){setError(e&&typeof e==="object"&&"message" in e?String(e.message):"Review failed. Retry.");}finally{setBusy(false);}
  }
  const actions=s.status==="pending_review"?["approve","reject"]:s.status==="approved"?["suspend"]:s.status==="suspended"?["reactivate"]:[];
  return <article className="rounded-2xl border border-border bg-card p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs font-semibold text-muted-foreground">{s.station_code}</p><h2 className="break-words text-lg font-bold">{s.business_name}</h2><p className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin size={15}/>{s.town}, {s.region}</p></div><StationStatus status={s.status}/></div>
    <Button className="mt-3" variant="outline" onClick={()=>setExpanded(x=>!x)} aria-expanded={expanded}>{expanded?"Hide details":"Review details"}</Button>
    {expanded&&<div className="mt-4 space-y-4 border-t border-border pt-4">
      <dl className="grid gap-3 text-sm sm:grid-cols-2">{[["Phone",s.contact_phone],["Alternative phone",s.alt_phone],["Email",s.email],["Region",s.region],["District",s.district],["Town",s.town],["Community",s.community],["Address",s.physical_address],["GhanaPost GPS",s.ghanapost_gps],["Coordinates",s.latitude!=null&&s.longitude!=null?s.latitude+", "+s.longitude:null],["Capacity",String(s.max_parcel_capacity)],["Services",s.collection_services.join(", ").replaceAll("_"," ")],["Operating days",s.operating_days.join(", ")],["Review reason",s.review_reason],["Suspension reason",s.suspension_reason]].map(([k,v])=><div key={k}><dt className="font-semibold">{k}</dt><dd className="mt-1 break-words text-muted-foreground">{v||"Not supplied"}</dd></div>)}</dl>
      <div className="text-sm"><p className="font-semibold">Opening hours</p><p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{JSON.stringify(s.opening_hours)}</p></div>
      <section><h3 className="font-semibold">Review history</h3>{log.isPending?<p className="text-sm">Loading…</p>:log.isError?<Button variant="outline" onClick={()=>void log.refetch()}>Retry history</Button>:<div className="mt-2 space-y-2">{log.data?.map(l=><div key={l.id} className="rounded-lg bg-muted p-3 text-sm"><p className="font-semibold">{l.action} · {new Date(l.created_at).toLocaleString("en-GH")}</p><p>{l.old_status??"—"} → {l.new_status??"—"}</p>{l.reason&&<p className="break-words">{l.reason}</p>}</div>)}</div>}</section>
      {(s.status==="approved"||s.status==="suspended")&&<div className="border-t border-border pt-4"><PickupStationWallet key={userId+":"+s.id} userId={userId} stationId={s.id} admin/></div>}
      {(s.status==="approved"||s.status==="suspended")&&<div className="border-t border-border pt-4"><PickupTransportSettlement key={userId+":"+s.id} userId={userId} stationId={s.id} admin/></div>}
      {!!actions.length&&<fieldset disabled={busy} className="space-y-3 border-t border-border pt-4"><label className="block text-sm font-semibold">Review reason<textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={500} className="mt-1.5 w-full rounded-xl border border-input bg-background p-3" placeholder="Required for rejection and suspension"/></label>{actions.some(a=>a==="approve"||a==="reactivate")&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)} className="mt-1"/> I have verified the business identity, physical location and eligibility outside this screen.</label>}<div className="flex flex-wrap gap-2">{actions.map(a=><Button key={a} type="button" variant={a==="reject"||a==="suspend"?"destructive":"default"} onClick={()=>void decide(a)} className="capitalize">{busy?"Processing…":a}</Button>)}</div></fieldset>}
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>}
  </article>;
}

function PickupPolicyPanel({userId}:{userId:string}){
  const qc=useQueryClient();const [open,setOpen]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
  const q=useQuery({queryKey:["pickup-admin-policy",userId],enabled:open,queryFn:async()=>{
    const r=await pickupDb.from("pickup_settings").select("marketplace_max_fee,holding_period_days,return_after_days,cod_enabled,require_customer_verification,verification_method,transport_markup_percent").eq("id",true).single();
    if(r.error)throw r.error;return r.data as {marketplace_max_fee:number;holding_period_days:number;return_after_days:number;cod_enabled:boolean;require_customer_verification:boolean;verification_method:string;transport_markup_percent:number};
  }});
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy||!q.isSuccess)return;
    const fee=Number(new FormData(e.currentTarget).get("maxFee"));
    if(!Number.isFinite(fee)||fee<0||fee>1000){setError("Enter an amount from GH₵ 0 to GH₵ 1,000.");return;}
    if(!window.confirm("Change the maximum advertised and newly negotiated fee? Listings above the limit will be hidden. Existing agreed fees remain unchanged."))return;
    setBusy(true);setError("");setNotice("");
    try{const r=await pickupDb.rpc("pickup_set_marketplace_fee_limit",{_max_fee:fee});if(r.error)throw r.error;await Promise.all([q.refetch(),qc.invalidateQueries({queryKey:["pickup-directory"]})]);setNotice("Fee limit updated.");}catch(e){setError(pickupError(e));}finally{setBusy(false);}
  }
  return <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex min-w-0 items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Settings2 size={22}/></span><div className="min-w-0"><h2 className="font-display text-lg font-bold">Network policy</h2><p className="text-sm text-muted-foreground">Manage fee limits and inspect configured pickup rules.</p></div></div><Button variant="outline" onClick={()=>setOpen(x=>!x)} aria-expanded={open}>{open?"Hide settings":"Open settings"}</Button></div>
    {open&&<div className="mt-4 border-t border-border pt-4">
      {q.isPending?<div role="status" className="h-28 animate-pulse rounded-xl bg-muted"><span className="sr-only">Loading pickup settings</span></div>:q.isError?<div role="alert">Unable to load pickup settings. <Button variant="outline" onClick={()=>void q.refetch()}>Retry</Button></div>:<>
      <form onSubmit={save} key={q.data.marketplace_max_fee} className="space-y-3"><label className="block text-sm font-semibold">Maximum individual marketplace fee (GHS)<input className="mt-2 min-h-11 w-full max-w-xs rounded-xl border border-input bg-background px-3" name="maxFee" type="number" min="0" max="1000" step="0.01" required defaultValue={q.data.marketplace_max_fee} disabled={busy}/></label><p className="text-xs text-muted-foreground">Applies to advertised and newly agreed fees, not transport or previously accepted fees.</p><Button type="submit" disabled={busy}>{busy?"Saving…":"Save fee limit"}</Button></form>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">{[["Holding period",q.data.holding_period_days+" days"],["Return after",q.data.return_after_days+" days"],["Transport markup",q.data.transport_markup_percent+"%"],["Customer verification",q.data.require_customer_verification?q.data.verification_method.replaceAll("_"," "):"Not required"],["COD policy flag",q.data.cod_enabled?"Enabled":"Disabled"]].map(([k,v])=><div key={k} className="min-w-0 rounded-xl bg-muted/70 p-3"><p className="text-xs text-muted-foreground">{k}</p><p className="mt-1 break-words text-sm font-bold">{v}</p></div>)}</div>
      <p className="mt-3 text-xs text-muted-foreground">Parcel and COD settings are read-only here until checkout, collection verification and remittance have been implemented and tested. A configured policy flag is not proof of operational availability.</p></>}
      {error&&<p className="mt-3 text-sm text-destructive" role="alert">{error}</p>}{notice&&<p className="mt-3 text-sm text-primary" role="status">{notice}</p>}
    </div>}
  </section>;
}
