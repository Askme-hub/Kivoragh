import { useState,useRef } from "react";
import { useQuery,useQueryClient } from "@tanstack/react-query";
import { MapPin,ShieldCheck,RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PickupMap } from "@/components/LocationPicker";
import { stationPoint,stationDirections } from "@/lib/pickup-location";
import { Button } from "@/components/ui/button";
import { useAuth,useIsAdmin } from "@/hooks/use-auth";
type Station={id:string;business_name:string;station_code:string;contact_phone:string;email:string|null;region:string;district:string;town:string;physical_address:string;ghanapost_gps:string|null;latitude:number|null;longitude:number|null;opening_hours:Record<string,string>;operating_days:string[];collection_services:string[];max_parcel_capacity:number;status:string;review_reason:string|null;suspension_reason:string|null;submitted_at:string|null};
const statuses=["pending_review","approved","rejected","suspended","draft"];
type Action="approve"|"reject"|"suspend"|"reactivate";
function Review({station,onChanged}:{station:Station;onChanged:()=>Promise<unknown>}){
 const [reason,setReason]=useState(""),[verified,setVerified]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 const point=stationPoint(station.latitude,station.longitude);
 async function decide(action:Action){
  if(lock.current||((action==="approve"||action==="reactivate")&&(!point||!verified))||(["reject","suspend"].includes(action)&&reason.trim().length<5))return;
  if(!confirm(action+" "+station.business_name+"? "+(action==="suspend"?"Active partnerships will be suspended and pending requests terminated.":"")))return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   const {data,error}=await(supabase as any).rpc("pickup_admin_review",{_station_id:station.id,_action:action,_reason:reason.trim()||null});
   if(error)throw error;
   setMessage("Station status: "+String(data));await onChanged();
  }catch(e:any){setMessage(e?.message||"Could not confirm decision. Refresh before retrying.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <article className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4">
 <div className="flex items-start gap-2"><MapPin size={20} className="shrink-0 text-primary"/><div className="min-w-0 flex-1"><h3 className="break-words font-bold">{station.business_name}</h3><p className="text-xs text-muted-foreground">{station.station_code} · {station.town}, {station.region}</p></div><span className="rounded bg-muted px-2 py-1 text-xs capitalize">{station.status.replaceAll("_"," ")}</span></div>
 <dl className="space-y-2 text-sm">{[["Contact",station.contact_phone],["Email",station.email],["District",station.district],["Address",station.physical_address],["GhanaPost GPS",station.ghanapost_gps],["Capacity",String(station.max_parcel_capacity)],["Services",station.collection_services.join(", ").replaceAll("_"," ")],["Submitted",station.submitted_at?new Date(station.submitted_at).toLocaleString():null]].map(([k,v])=><div key={k} className="flex justify-between gap-3"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words text-right">{v||"Not provided"}</dd></div>)}</dl>
 <details className="rounded-lg bg-muted/40 p-3 text-xs"><summary className="cursor-pointer font-semibold">Operating hours</summary>{station.operating_days.map(d=><p key={d} className="mt-1 capitalize">{d}: {station.opening_hours[d]||"Not supplied"}</p>)}</details>
 {point?<div className="rounded-lg border border-border p-3"><p className="text-xs font-semibold">Registered pin: {point.lat.toFixed(6)}, {point.lng.toFixed(6)}</p><PickupMap point={point} publicPoint={false}/><a href={stationDirections(point)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">Open directions in Google Maps</a></div>:<p className="rounded-lg bg-muted p-3 text-sm">No valid Ghana location pin. Request correction before approval.</p>}
 {station.review_reason&&<p className="text-xs">Review feedback: {station.review_reason}</p>}{station.suspension_reason&&<p className="text-xs">Suspension reason: {station.suspension_reason}</p>}
 {["pending_review","approved","suspended"].includes(station.status)&&<>
 <label className="block text-xs font-semibold">Review notes (required for rejection or suspension)<textarea value={reason} maxLength={500} disabled={busy} onChange={e=>setReason(e.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-sm"/></label>
 {["pending_review","suspended"].includes(station.status)&&<label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={verified} disabled={!point||busy} onChange={e=>setVerified(e.target.checked)}/>I have reviewed the physical address and confirmed the station pin.</label>}
 <div className="flex flex-wrap gap-2">{station.status==="pending_review"&&<><Button disabled={busy||!point||!verified} onClick={()=>decide("approve")}>Approve station</Button><Button variant="outline" disabled={busy||reason.trim().length<5} onClick={()=>decide("reject")}>Reject application</Button></>}{station.status==="approved"&&<Button variant="destructive" disabled={busy||reason.trim().length<5} onClick={()=>decide("suspend")}>Suspend station</Button>}{station.status==="suspended"&&<Button disabled={busy||!point||!verified} onClick={()=>decide("reactivate")}>Reactivate station</Button>}</div></>}
 {message&&<p role="status" className="text-sm">{message}</p>}
 </article>;
}
export function AdminPickupStations(){
 const {user}=useAuth();const role=useIsAdmin(user);const qc=useQueryClient();const [status,setStatus]=useState("pending_review"),[page,setPage]=useState(0);
 const q=useQuery({queryKey:["admin-pickup-stations",user?.id,status,page],enabled:!!user&&role.data===true,retry:false,refetchInterval:60000,queryFn:async()=>{
 const {data,error,count}=await(supabase as any).from("pickup_stations").select("id,business_name,station_code,contact_phone,email,region,district,town,physical_address,ghanapost_gps,latitude,longitude,opening_hours,operating_days,collection_services,max_parcel_capacity,status,review_reason,suspension_reason,submitted_at",{count:"exact"}).eq("status",status).order("created_at",{ascending:false}).range(page*20,page*20+19);
 if(error)throw error;return {rows:(data??[]) as Station[],count:count as number|null};
 }});
 if(role.data!==true)return null;
 return <section id="pickup-stations" className="scroll-mt-32 space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
 <div className="flex flex-wrap items-center gap-3"><ShieldCheck size={24} className="text-primary"/><div className="min-w-0 flex-1"><h2 className="text-lg font-bold">Pickup station management</h2><p className="text-xs text-muted-foreground">Review applications, verify map locations and manage station approvals.</p></div><Button variant="outline" size="sm" disabled={q.isFetching} onClick={()=>q.refetch()}><RefreshCw size={15}/>Refresh</Button></div>
 <div className="flex flex-wrap gap-2">{statuses.map(s=><Button key={s} size="sm" variant={status===s?"default":"outline"} onClick={()=>{setStatus(s);setPage(0);}}>{s.replaceAll("_"," ")}</Button>)}</div>
 {q.isPending?<p role="status">Loading applications…</p>:q.isError?<p role="alert" className="text-sm text-destructive">Unable to load stations. Refresh to retry.</p>:<><p className="text-xs text-muted-foreground">{q.data?.count??"Unknown"} matching stations</p>{!q.data?.rows.length&&<p className="py-6 text-center text-sm text-muted-foreground">No stations on this page.</p>}<div className="grid gap-3 xl:grid-cols-2">{q.data?.rows.map(s=><Review key={s.id+":"+s.status+":"+s.latitude+":"+s.longitude} station={s} onChanged={async()=>{await qc.invalidateQueries({queryKey:["admin-nav-counts"]});await q.refetch();}}/>)}</div><div className="flex items-center justify-between"><Button variant="outline" disabled={page===0||q.isFetching} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-xs">Page {page+1}</span><Button variant="outline" disabled={q.isFetching||((q.data?.count??0)<=(page+1)*20)} onClick={()=>setPage(p=>p+1)}>Next</Button></div></>}
 </section>;
}
