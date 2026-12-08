import { VerificationMark } from "@/components/VerificationMark";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Phone, Store, RefreshCw, Search, Clock3, Handshake, PackageCheck, AlertCircle, MessageCircle, ClipboardList } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { PickupCodPolicies } from "@/components/pickup/PickupCodPolicies";
import { PickupAgreements } from "@/components/pickup/PickupAgreements";
import { PickupTransportSettlement } from "@/components/pickup/PickupTransportSettlement";
import { PickupTransportQuotes } from "@/components/pickup/PickupTransportQuotes";
import { PickupParcelWorkspace } from "@/components/pickup/PickupParcelWorkspace";
import { PickupInbox } from "@/components/pickup/PickupInbox";
import { pickupDb, pickupError, feeText } from "@/components/pickup/ApprovedStationTools";

export const Route=createFileRoute("/seller/pickup-stations")({
  component:SellerPickupDirectory,
  head:()=>({meta:[{title:"Find pickup partners — Kivora Seller"},{name:"robots",content:"noindex, nofollow"}]})
});
type Listing={station_id:string;listing_id:string;version_number:number;station_code:string;business_name:string;region:string;district:string;town:string;community:string|null;public_address:string;ghanapost_gps:string|null;public_phone:string;public_description:string;latitude:number|null;longitude:number|null;opening_hours:Record<string,unknown>;operating_days:string[];collection_services:string[];max_parcel_capacity:number;small_parcel_fee:number;medium_parcel_fee:number;large_parcel_fee:number;cod_extra_fee:number|null;return_fee:number|null;approved_at:string|null};
type Partnership={id:string;station_id:string;status:string};
const regions=["Ahafo","Ashanti","Bono","Bono East","Central","Eastern","Greater Accra","North East","Northern","Oti","Savannah","Upper East","Upper West","Volta","Western","Western North"];
const pageSize=24;
const field="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 py-2 text-sm";
function SellerPickupDirectory(){
  const {user}=useAuth();const qc=useQueryClient();
  const [region,setRegion]=useState("");const [input,setInput]=useState("");const [search,setSearch]=useState("");const [page,setPage]=useState(0);
  const [tab,setTab]=useState<"discover"|"agreements"|"messages"|"parcels"|"quotes"|"settlement"|"cod">("discover");
  const [thread,setThread]=useState<string|null>(null);
  const q=useQuery({queryKey:["pickup-directory",user?.id,region,search,page],enabled:!!user,queryFn:async()=>{
    const r=await pickupDb.rpc("pickup_marketplace_list",{_region:region||null,_query:search||null,_limit:pageSize,_offset:page*pageSize});
    if(r.error)throw r.error;return (r.data??[]) as Listing[];
  }});
  const partnerships=useQuery({queryKey:["pickup-seller-partnerships",user?.id],enabled:!!user,queryFn:async()=>{
    const r=await pickupDb.from("seller_pickup_partnerships").select("id,station_id,status").eq("seller_id",user!.id).in("status",["requested","active","suspended"]);
    if(r.error)throw r.error;return (r.data??[]) as Partnership[];
  }});
  const refresh=()=>Promise.all([qc.invalidateQueries({queryKey:["pickup-directory",user?.id]}),qc.invalidateQueries({queryKey:["pickup-seller-partnerships",user?.id]})]);
  return <div className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
    <section className="rounded-3xl bg-[#4c1d95] p-5 text-white sm:p-7"><p className="flex items-center gap-2 text-xs font-bold tracking-wider text-violet-200"><PackageCheck size={18}/> KIVORA PICKUP NETWORK</p><h1 className="mt-2 font-display text-2xl font-bold sm:text-3xl">Pickup partner hub</h1><p className="mt-2 max-w-xl text-sm text-violet-100">Discover stations, manage partnerships, communicate with operators and track assigned parcels.</p></section>
    <nav aria-label="Pickup marketplace sections" className="grid grid-cols-2 gap-1 rounded-2xl sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 border border-border bg-card p-1.5">{([{id:"discover",title:"Discover",icon:Search},{id:"agreements",title:"Agreements",icon:Handshake},{id:"messages",title:"Messages",icon:MessageCircle},{id:"parcels",title:"Parcels",icon:PackageCheck},{id:"quotes",title:"Quotes",icon:Clock3},{id:"settlement",title:"Transport",icon:Store},{id:"cod",title:"COD",icon:ClipboardList}] as const).map(({id,title,icon:Icon})=><button key={id} type="button" aria-pressed={tab===id} onClick={()=>setTab(id)} className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-xs font-bold sm:flex-row sm:gap-2 sm:text-sm ${tab===id?"bg-primary text-primary-foreground":"text-muted-foreground hover:bg-muted"}`}><Icon size={17}/>{title}</button>)}</nav>
    {tab==="cod"&&user&&<PickupCodPolicies key={user.id} userId={user.id}/>}
    {tab==="settlement"&&user&&<PickupTransportSettlement key={user.id} userId={user.id}/>}
    {tab==="quotes"&&user&&<PickupTransportQuotes key={user.id} userId={user.id} side="seller"/>}
    {tab==="parcels"&&user&&<PickupParcelWorkspace userId={user.id}/>}
    {tab==="agreements"&&user&&<PickupAgreements userId={user.id} side="seller" labels={Object.fromEntries((q.data??[]).map(s=>[s.station_id,s.business_name]))}/>}
    {tab==="messages"&&user&&<PickupInbox key={thread??"inbox"} userId={user.id} side="seller" initialThread={thread}/>}
    {tab==="discover"&&<><form onSubmit={e=>{e.preventDefault();setSearch(input.trim());setPage(0);}} className="flex flex-wrap items-center gap-2"><div className="relative min-w-[180px] flex-1"><Search size={17} className="pointer-events-none absolute left-3 top-3.5 text-muted-foreground"/><input aria-label="Search pickup station name or location" maxLength={120} value={input} onChange={e=>setInput(e.target.value)} placeholder="Town, district or station code" className={field+" w-full pl-9"}/></div><select aria-label="Region" className={field} value={region} onChange={e=>{setRegion(e.target.value);setPage(0);}}><option value="">All regions</option>{regions.map(r=><option key={r}>{r}</option>)}</select><Button type="submit">Search</Button><Button type="button" variant="outline" size="icon" aria-label="Refresh station directory" onClick={()=>void refresh()}><RefreshCw className={q.isFetching?"animate-spin":""} size={16}/></Button></form>
    <div className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">Advertised rates are in Ghana cedis per parcel. Transport is separate at actual cost. This directory does not enable customer checkout.</div>
    {q.isPending?<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" role="status">{[0,1,2].map(i=><div key={i} className="h-56 animate-pulse rounded-2xl bg-muted"/>)}<span className="sr-only">Loading pickup stations</span></div>:q.isError?<div className="rounded-2xl border border-border bg-card p-5" role="alert"><AlertCircle size={20}/><p className="my-2">Could not load the directory. An approved seller account is required.</p><Button onClick={()=>void q.refetch()}>Retry</Button></div>:<>
      {partnerships.isError&&<div role="alert" className="rounded-xl bg-muted p-3 text-sm">Could not load your existing partnerships. <button className="font-bold text-primary" onClick={()=>void partnerships.refetch()}>Retry</button></div>}
      {!q.data?.length?<div className="rounded-2xl border border-border bg-card p-8 text-center"><Store size={36} className="mx-auto text-muted-foreground"/><h2 className="mt-3 font-bold">No published stations found</h2><p className="mt-1 text-sm text-muted-foreground">Try another location or check back as new pickup partners join.</p></div>:<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{q.data.map(s=><StationCard key={s.listing_id} listing={s} partnership={partnerships.data?.find(p=>p.station_id===s.station_id)} ready={partnerships.isSuccess} refresh={refresh} onOpenChat={id=>{setThread(id);setTab("messages");}} onAgreements={()=>setTab("agreements")}/>)}</div>}
      <div className="flex items-center justify-between"><Button variant="outline" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-sm">Page {page+1}</span><Button variant="outline" disabled={(q.data?.length??0)<pageSize} onClick={()=>setPage(p=>p+1)}>Next</Button></div>
    </>}</>}
  </div>;
}
function StationCard({listing:s,partnership,ready,refresh,onOpenChat,onAgreements}:{listing:Listing;partnership?:Partnership;ready:boolean;refresh:()=>Promise<unknown>;onOpenChat:(id:string)=>void;onAgreements:()=>void}){
  const [details,setDetails]=useState(false);const [request,setRequest]=useState(false);const [note,setNote]=useState("");const [busy,setBusy]=useState(false);const [error,setError]=useState("");
  async function openChat(){if(busy)return;setBusy(true);setError("");try{const r=await pickupDb.rpc("pickup_open_conversation",{_station_id:s.station_id});if(r.error)throw r.error;if(typeof r.data!=="string")throw Error("No conversation returned");onOpenChat(r.data);}catch(e){setError(pickupError(e));}finally{setBusy(false);}}
  async function submit(){
    if(busy||!ready||partnership)return;setBusy(true);setError("");
    try{const r=await pickupDb.rpc("pickup_request_priced_partnership",{_station_id:s.station_id,_listing_id:s.listing_id,_note:note.trim()||null});if(r.error)throw r.error;setRequest(false);await refresh();onAgreements();}
    catch(e){setError(pickupError(e));}finally{setBusy(false);}
  }
  return <article className="min-w-0 space-y-4 rounded-2xl border border-border bg-card p-4">
    <div className="flex gap-3"><div className="grid size-12 shrink-0 place-items-center rounded-xl bg-emerald-700 text-white"><Store size={24}/></div><div className="min-w-0 flex-1"><p className="text-xs font-semibold text-muted-foreground">{s.station_code}</p><h2 className="break-words text-lg font-bold">{s.business_name}</h2><p className="flex gap-1 text-xs text-muted-foreground"><MapPin size={14} className="shrink-0"/>{s.town}, {s.region}</p><p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-foreground"><VerificationMark size={14}/> Approved station</p></div></div>
    <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-2 text-center">{[["Small",s.small_parcel_fee],["Medium",s.medium_parcel_fee],["Large",s.large_parcel_fee]].map(([label,fee])=><div key={String(label)}><p className="text-xs text-muted-foreground">{label}</p><p className="text-sm font-bold tabular-nums">{feeText(Number(fee))}</p></div>)}</div>
    <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>setDetails(x=>!x)} aria-expanded={details}>{details?"Hide details":"View details"}</Button>{/^0[0-9]{9}$/.test(s.public_phone)&&<Button asChild variant="outline"><a href={"tel:"+s.public_phone}><Phone size={15}/> Call</a></Button>}<Button variant="outline" disabled={busy} onClick={()=>void openChat()}><MessageCircle size={15}/> Message</Button></div>
    {details&&<div className="space-y-2 border-t border-border pt-3 text-sm break-words">{s.public_description&&<p>{s.public_description}</p>}<p><strong>Address:</strong> {s.public_address}, {s.district}{s.ghanapost_gps&&" · "+s.ghanapost_gps}</p>{s.latitude!=null&&s.longitude!=null&&Number.isFinite(Number(s.latitude))&&Number.isFinite(Number(s.longitude))&&<a className="inline-flex items-center gap-1 font-semibold text-primary" target="_blank" rel="noopener noreferrer" href={"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(s.latitude+","+s.longitude)}><MapPin size={15}/> View map pin</a>}<p><strong>Business phone:</strong> {s.public_phone}</p><p><strong>Storage capacity:</strong> {s.max_parcel_capacity} parcels (declared maximum, not current availability)</p><p><strong>Services:</strong> {s.collection_services.join(", ").replaceAll("_"," ")}</p><p className="flex gap-1"><Clock3 className="shrink-0" size={16}/> Operating hours</p><div className="space-y-1">{s.operating_days.map(d=><p className="capitalize" key={d}>{d}: {typeof s.opening_hours?.[d]==="string"?String(s.opening_hours[d]):"Contact station"}</p>)}</div>{s.cod_extra_fee!=null&&<p>COD handling extra: {feeText(s.cod_extra_fee)}</p>}{s.return_fee!=null&&<p>Return handling: {feeText(s.return_fee)}</p>}</div>}
    {partnership?<Button variant="outline" className="w-full" onClick={onAgreements}>View {partnership.status} partnership</Button>:request?<div className="space-y-2 rounded-xl border border-border p-3"><p className="text-sm">Request a partnership using advertised price version {s.version_number}. The station must accept your offer before activation.</p><label className="block text-sm">Note (optional)<textarea className={field+" mt-1 w-full"} value={note} onChange={e=>setNote(e.target.value)} maxLength={500}/></label><div className="flex flex-wrap gap-2"><Button disabled={busy||!ready} onClick={()=>void submit()}>{busy?"Sending…":"Send request"}</Button><Button disabled={busy} variant="outline" onClick={()=>setRequest(false)}>Cancel</Button></div></div>:<Button disabled={!ready} className="w-full" onClick={()=>setRequest(true)}><Handshake size={17}/> Request partnership</Button>}
    {error&&<p className="text-sm text-destructive" role="alert">{error}</p>}
  </article>;
}
