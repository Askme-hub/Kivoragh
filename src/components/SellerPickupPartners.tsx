import { PickupMap } from "@/components/LocationPicker";
import { stationPoint,stationDirections } from "@/lib/pickup-location";
import { PickupAgreement } from "@/components/PickupAgreements";
import { useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin, RefreshCw, Store, Handshake } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Station = {latitude:number|null;longitude:number|null;station_id:string;listing_id:string;version_number:number;small_parcel_fee:number;medium_parcel_fee:number;large_parcel_fee:number;cod_extra_fee:number|null;return_fee:number|null;public_phone:string;public_description:string;station_code:string;business_name:string;region:string;town:string;public_address:string;collection_services:string[]};
type Partnership = {id:string;station_id:string;status:string;requested_at:string;station_name?:string;station_code?:string};
export function SellerPickupPartners({userId}:{userId:string}){
 const [search,setSearch]=useState("");
 const [tab,setTab]=useState<"partners"|"directory">("partners");
 const [page,setPage]=useState(0);
 const [submittedSearch,setSubmittedSearch]=useState("");
 const [selected,setSelected]=useState<Station|null>(null);
 const [note,setNote]=useState("");
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const lock=useRef(false);
 const money=(n:number|null)=>n===null?"Not offered":"GH₵ "+Number(n).toFixed(2);
 const directory=useQuery({
  queryKey:["seller-pickup-directory",userId,submittedSearch,page],enabled:tab==="directory",retry:false,
  queryFn:async()=>{
   const {data,error}=await (supabase as any).rpc("pickup_marketplace_list",{_region:null,_query:submittedSearch||null,_limit:30,_offset:page*30});
   if(error)throw error;
   return (data??[]) as Station[];
  }
 });
 const partners=useQuery({
  queryKey:["seller-pickup-partners",userId],retry:false,refetchInterval:60000,
  queryFn:async()=>{
   const {data,error}=await (supabase as any).from("seller_pickup_partnerships").select("id,station_id,status,requested_at").eq("seller_id",userId).order("requested_at",{ascending:false}).limit(50);
   if(error)throw error;
   const rows=(data??[]) as Partnership[];
   if(!rows.length)return rows;
   const identities=await (supabase as any).rpc("pickup_partnership_identities",{_partnership_ids:rows.map(x=>x.id)});
   if(identities.error)throw identities.error;
   return rows.map(row=>({...row,...(identities.data??[]).find((i:{partnership_id:string})=>i.partnership_id===row.id)})) as Partnership[];
  }
 });
 const visible=directory.data??[];
 async function request(){
  if(!selected||lock.current)return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   const {error}=await (supabase as any).rpc("pickup_request_priced_partnership",{_station_id:selected.station_id,_listing_id:selected.listing_id,_note:note.trim()||null});
   if(error)throw error;
   setSelected(null);setNote("");setMessage("Partnership request sent. The station must accept the pricing agreement.");
   await partners.refetch();setTab("partners");
  }catch(e:any){setMessage(typeof e?.message==="string"?e.message:"Unable to submit request. Refresh the listing and try again.");}
  finally{lock.current=false;setBusy(false);}
 }
 const activeQuery=tab==="partners"?partners:directory;
 return <section id="pickup-partners" className="scroll-mt-24 space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
  <div className="flex flex-wrap items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><Handshake size={22}/></span><div className="min-w-0 flex-1"><h2 className="text-base font-bold">Pickup partnerships</h2><p className="text-xs text-muted-foreground">Review your station agreements and discover approved collection partners.</p></div><Button type="button" variant="outline" size="sm" disabled={activeQuery.isFetching} onClick={()=>activeQuery.refetch()}><RefreshCw size={15} className={activeQuery.isFetching?"animate-spin":""}/> Refresh</Button></div>
  <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">{(["partners","directory"] as const).map(t=><button key={t} type="button" aria-pressed={tab===t} onClick={()=>setTab(t)} className={"min-h-11 rounded-lg px-2 text-xs font-semibold "+(tab===t?"bg-card text-primary shadow-sm":"text-muted-foreground")}>{t==="partners"?"My partnerships":"Find stations"}</button>)}</div>
  {message&&<p role="status" className="rounded-lg border border-border bg-muted/40 p-3 text-sm">{message}</p>}
  {activeQuery.isPending?<div role="status" aria-label="Loading pickup partnerships" className="h-24 animate-pulse rounded-lg bg-muted"/>:activeQuery.isError?<p className="text-sm text-destructive">Unable to load pickup information. Refresh to retry.</p>:tab==="partners"?<>
   <div className="grid grid-cols-3 gap-2">{["active","requested","suspended"].map(status=><div key={status} className="rounded-lg bg-muted/50 p-3"><p className="text-xl font-bold">{(partners.data??[]).filter(p=>p.status===status).length}</p><p className="text-xs capitalize text-muted-foreground">{status} · listed</p></div>)}</div>
   {(partners.data??[]).length===0&&<p className="py-5 text-center text-sm text-muted-foreground">No partnerships yet. Browse approved stations to plan your pickup network.</p>}
   <div className="grid gap-2 xl:grid-cols-2">{(partners.data??[]).map(p=><article key={p.id} className="space-y-3 rounded-xl border border-border p-3"><div className="flex items-start gap-3"><Store size={20} className="shrink-0 text-primary"/><div className="min-w-0 flex-1"><h3 className="break-words text-sm font-semibold">{p.station_name||"Pickup station"}</h3><p className="text-xs text-muted-foreground">{p.station_code} · {new Date(p.requested_at).toLocaleDateString()}</p></div><span className="rounded-md bg-muted px-2 py-1 text-xs font-medium capitalize">{p.status}</span></div><PickupAgreement partnership={p} userId={userId} side="seller" onChanged={()=>partners.refetch()}/></article>)}</div>
   {(partners.data??[]).length===50&&<p className="text-xs text-muted-foreground">Showing the 50 most recent partnerships.</p>}
  </>:<>
   <form className="flex gap-2" onSubmit={e=>{e.preventDefault();setPage(0);setSubmittedSearch(search.trim());}}><Input value={search} maxLength={120} onChange={e=>setSearch(e.target.value)} placeholder="Search station, town or region" aria-label="Search pickup stations"/><Button type="submit" variant="outline">Search</Button></form>
   <p className="text-xs text-muted-foreground">Only approved stations currently accepting partnerships with published rates are listed. Review the pricing before sending a request.</p>
   {!visible.length&&<p className="py-5 text-center text-sm text-muted-foreground">No matching approved stations.</p>}
   <div className="grid gap-2 xl:grid-cols-2">{visible.map(st=><article key={st.station_code} className="space-y-2 rounded-xl border border-border p-3"><div className="flex items-start gap-3"><MapPin size={20} className="shrink-0 text-primary"/><div className="min-w-0"><h3 className="break-words text-sm font-bold">{st.business_name}</h3><p className="text-xs text-muted-foreground">{st.town}, {st.region} · {st.station_code}</p><p className="mt-1 break-words text-xs">{st.public_address}</p></div></div><div className="flex flex-wrap gap-1">{(st.collection_services??[]).map(service=><span key={service} className="rounded-md bg-muted px-2 py-1 text-xs">{service.replaceAll("_"," ")}</span>)}</div>
   <dl className="space-y-1.5 rounded-lg bg-muted/40 p-3 text-xs">{([["Small parcel",st.small_parcel_fee],["Medium parcel",st.medium_parcel_fee],["Large parcel",st.large_parcel_fee],["COD service (not enabled for checkout)",st.cod_extra_fee],["Return drop-off",st.return_fee]] as [string,number|null][]).map(([label,fee])=><div key={label} className="flex justify-between gap-3"><dt>{label}</dt><dd className="font-semibold">{money(fee)}</dd></div>)}</dl>
   {stationPoint(st.latitude,st.longitude)&&<><PickupMap point={stationPoint(st.latitude,st.longitude)!}/><a href={stationDirections(stationPoint(st.latitude,st.longitude)!)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center text-xs font-semibold text-primary">Open directions</a></>}
   {st.public_description&&<p className="text-xs text-muted-foreground">{st.public_description}</p>}
   <Button type="button" className="w-full" variant="outline" disabled={busy||!partners.isSuccess||(partners.data??[]).some(p=>p.station_id===st.station_id&&["active","requested","suspended"].includes(p.status))} onClick={()=>{setSelected(st);setNote("");setMessage("");}}>{(partners.data??[]).some(p=>p.station_id===st.station_id&&["active","requested","suspended"].includes(p.status))?"Partnership already exists":"Review and request partnership"}</Button>
   </article>)}</div>
   <div className="flex justify-between items-center"><Button type="button" variant="outline" disabled={page===0||directory.isFetching} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-xs">Page {page+1}</span><Button type="button" variant="outline" disabled={visible.length<30||page>=333||directory.isFetching} onClick={()=>setPage(p=>p+1)}>Next</Button></div>
  </>}
  {selected&&<div role="dialog" aria-modal="true" aria-label="Review partnership request" className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/60 p-4"><div className="w-full max-w-md space-y-4 rounded-2xl bg-card p-5 shadow-xl">
   <h3 className="text-lg font-bold">Review partnership request</h3><p className="text-sm">{selected.business_name} · listing version {selected.version_number}</p>
   <dl className="space-y-2 rounded-lg bg-muted p-3 text-sm">{([["Small",selected.small_parcel_fee],["Medium",selected.medium_parcel_fee],["Large",selected.large_parcel_fee],["COD service",selected.cod_extra_fee],["Returns",selected.return_fee]] as [string,number|null][]).map(([label,fee])=><div key={label} className="flex justify-between"><dt>{label}</dt><dd className="font-semibold">{money(fee)}</dd></div>)}</dl>
   <p className="text-xs text-muted-foreground">Sending this request proposes the published rates. It does not activate the partnership or authorize payment. The station must accept. COD checkout remains unavailable.</p>
   <label className="block text-xs font-medium">Optional note<textarea maxLength={500} value={note} onChange={e=>setNote(e.target.value)} disabled={busy} className="mt-1 w-full rounded-lg border border-border bg-background p-3 text-sm" rows={3}/></label>
   {message&&<p role="status" className="text-xs">{message}</p>}
   <div className="flex gap-2"><Button type="button" variant="outline" disabled={busy} onClick={()=>setSelected(null)}>Cancel</Button><Button type="button" disabled={busy} onClick={request}>{busy?"Sending…":"Send request"}</Button></div>
  </div></div>}
 </section>;
}
