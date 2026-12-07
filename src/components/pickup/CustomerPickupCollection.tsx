import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock3, KeyRound, MapPin, PackageCheck, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pickupDb, pickupError } from "./ApprovedStationTools";

type Parcel={parcel_id:string;barcode:string;status:"prepared"|"dispatched"|"received"|"collected";station_name:string;station_code:string;station_address:string;station_town:string;station_region:string;received_at:string|null;collected_at:string|null;code_available:boolean};
type Workspace={enabled:boolean;parcels:Parcel[]};
const labels={prepared:"Preparing parcel",dispatched:"On the way to the station",received:"Ready for collection",collected:"Collection recorded"} as const;
function CollectionCard({p,enabled,onRefresh}:{p:Parcel;enabled:boolean;onRefresh:()=>void}){
  const [secret,setSecret]=useState<{code:string;expires_at:string}|null>(null);
  const [now,setNow]=useState(0);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
  const alive=useRef(true);const lock=useRef(false);const permitted=useRef(false);
  permitted.current=enabled&&p.code_available&&p.status==="received";
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(()=>{if(!permitted.current)setSecret(null);},[enabled,p.code_available,p.status]);
  useEffect(()=>{if(!secret)return;const tick=()=>{const t=Date.now();setNow(t);if(t>=Date.parse(secret.expires_at))setSecret(null);};tick();const timer=window.setInterval(tick,1000);return()=>window.clearInterval(timer);},[secret]);
  useEffect(()=>{const clear=()=>{if(document.visibilityState==="hidden")setSecret(null);};document.addEventListener("visibilitychange",clear);return()=>document.removeEventListener("visibilitychange",clear);},[]);
  async function issue(){
    if(!permitted.current||lock.current)return;
    lock.current=true;setBusy(true);setError("");setSecret(null);
    try{
      const r=await pickupDb.rpc("pickup_issue_collection_code",{_parcel_id:p.parcel_id});
      if(r.error)throw r.error;
      const next=r.data;
      if(typeof next?.code!=="string"||next.code.length!==8||!/^\d+$/.test(next.code)||!Number.isFinite(Date.parse(next.expires_at)))throw Error("Collection code unavailable");
      if(alive.current&&permitted.current&&document.visibilityState==="visible"){setNow(Date.now());setSecret({code:next.code,expires_at:next.expires_at});}
    }catch(e){if(alive.current)setError(pickupError(e));}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  const seconds=secret?Math.max(0,Math.ceil((Date.parse(secret.expires_at)-now)/1000)):0;
  const show=secret&&seconds>0&&permitted.current;
  return <article className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4">
    <div className="flex min-w-0 items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-600/10 text-emerald-700 dark:text-emerald-300">{p.status==="collected"?<CheckCircle2 size={24}/>:<PackageCheck size={24}/>}</span><div className="min-w-0"><h3 className="break-words font-bold">{labels[p.status]??p.status}</h3><p className="text-xs text-muted-foreground">{p.station_name} · {p.station_code}</p></div></div>
    <p className="flex items-start gap-2 break-words text-sm"><MapPin size={16} className="mt-0.5 shrink-0 text-muted-foreground"/><span>{p.station_address}, {p.station_town}, {p.station_region}</span></p>
    <p className="break-all font-mono text-xs text-muted-foreground">{p.barcode}</p>
    {p.collected_at?<p className="text-sm">Handover recorded {new Date(p.collected_at).toLocaleString("en-GH")}</p>:p.received_at?<p className="text-xs text-muted-foreground">Received {new Date(p.received_at).toLocaleString("en-GH")}</p>:null}
    {permitted.current&&<><p className="text-sm text-muted-foreground">Request a code only when you are at the station and ready to receive this parcel.</p>
      {show?<div className="rounded-xl border border-border bg-muted/40 p-4 text-center"><ShieldCheck className="mx-auto text-primary" size={28}/><p className="mt-2 text-sm font-bold">Private collection code</p><p className="my-2 break-all font-mono text-2xl font-bold tracking-wider sm:text-3xl">{secret.code}</p><p className="flex items-center justify-center gap-1 text-xs text-muted-foreground"><Clock3 size={14}/> Expires in {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,"0")}</p><p className="mt-2 text-xs">Show only to the authorized station agent after checking your parcel. This code is not sent by SMS.</p><Button className="mt-3" variant="outline" onClick={()=>setSecret(null)}>Hide code</Button></div>:<Button className="w-full sm:w-auto" disabled={busy} onClick={()=>void issue()}><KeyRound size={17}/>{busy?"Requesting…":"Get collection code"}</Button>}
      {!show&&<p className="text-xs text-muted-foreground">A new code invalidates the old one. Requests are limited to three per hour, at least a minute apart.</p>}
    </>}
    {p.status==="received"&&!p.code_available&&<p className="text-sm text-muted-foreground">Collection verification is unavailable for this parcel. Contact support before attempting collection.</p>}
    {error&&<p role="alert" className="break-words text-sm text-destructive">{error}</p>}
    {p.status==="collected"&&<p className="text-xs text-muted-foreground">Physical handover is recorded separately from order completion and payment settlement.</p>}
    <button type="button" onClick={onRefresh} className="flex min-h-10 items-center gap-2 text-xs font-semibold text-primary"><RefreshCw size={14}/> Refresh collection status</button>
  </article>;
}
export function CustomerPickupCollection({orderId,userId}:{orderId:string;userId:string}){
  const q=useQuery({queryKey:["pickup-customer-collection",userId,orderId],queryFn:async()=>{
    const r=await pickupDb.rpc("pickup_customer_collection",{_order_id:orderId});
    if(r.error)throw r.error;
    if(typeof r.data?.enabled!=="boolean"||!Array.isArray(r.data.parcels))throw Error("Invalid collection response");
    return r.data as Workspace;
  },refetchInterval:15000,refetchOnWindowFocus:"always"});
  if(q.isPending)return null;
  if(q.isError)return <div className="mt-4 rounded-xl border border-border bg-card p-3 text-sm">Pickup details unavailable. <button onClick={()=>void q.refetch()} className="font-semibold text-primary">Retry</button></div>;
  if(!q.data.parcels.length)return null;
  return <section className="mt-4 min-w-0 space-y-3"><h2 className="font-display text-lg font-bold">Pickup collection</h2>{q.data.parcels.map(p=><CollectionCard key={userId+":"+p.parcel_id} p={p} enabled={q.isSuccess&&q.data.enabled} onRefresh={()=>void q.refetch()}/>)}</section>;
}
