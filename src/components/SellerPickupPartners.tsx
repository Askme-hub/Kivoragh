import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin, RefreshCw, Store, Handshake } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Station = {station_code:string;business_name:string;region:string;town:string;public_address:string;collection_services:string[]};
type Partnership = {id:string;status:string;requested_at:string;station_name?:string;station_code?:string};
export function SellerPickupPartners({userId}:{userId:string}){
 const [search,setSearch]=useState("");
 const [tab,setTab]=useState<"partners"|"directory">("partners");
 const directory=useQuery({
  queryKey:["seller-pickup-directory",userId],enabled:tab==="directory",retry:false,
  queryFn:async()=>{
   const {data,error}=await (supabase as any).rpc("pickup_discover_stations",{_region:null});
   if(error)throw error;
   return (data??[]) as Station[];
  }
 });
 const partners=useQuery({
  queryKey:["seller-pickup-partners",userId],retry:false,refetchInterval:60000,
  queryFn:async()=>{
   const {data,error}=await (supabase as any).from("seller_pickup_partnerships").select("id,status,requested_at").eq("seller_id",userId).order("requested_at",{ascending:false}).limit(50);
   if(error)throw error;
   const rows=(data??[]) as Partnership[];
   if(!rows.length)return rows;
   const identities=await (supabase as any).rpc("pickup_partnership_identities",{_partnership_ids:rows.map(x=>x.id)});
   if(identities.error)throw identities.error;
   return rows.map(row=>({...row,...(identities.data??[]).find((i:{partnership_id:string})=>i.partnership_id===row.id)})) as Partnership[];
  }
 });
 const visible=(directory.data??[]).filter(s=>[s.business_name,s.town,s.region,s.station_code].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
 const activeQuery=tab==="partners"?partners:directory;
 return <section id="pickup-partners" className="scroll-mt-24 space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
  <div className="flex flex-wrap items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><Handshake size={22}/></span><div className="min-w-0 flex-1"><h2 className="text-base font-bold">Pickup partnerships</h2><p className="text-xs text-muted-foreground">Review your station agreements and discover approved collection partners.</p></div><Button type="button" variant="outline" size="sm" disabled={activeQuery.isFetching} onClick={()=>activeQuery.refetch()}><RefreshCw size={15} className={activeQuery.isFetching?"animate-spin":""}/> Refresh</Button></div>
  <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">{(["partners","directory"] as const).map(t=><button key={t} type="button" aria-pressed={tab===t} onClick={()=>setTab(t)} className={"min-h-11 rounded-lg px-2 text-xs font-semibold "+(tab===t?"bg-card text-primary shadow-sm":"text-muted-foreground")}>{t==="partners"?"My partnerships":"Find stations"}</button>)}</div>
  {activeQuery.isPending?<div role="status" aria-label="Loading pickup partnerships" className="h-24 animate-pulse rounded-lg bg-muted"/>:activeQuery.isError?<p className="text-sm text-destructive">Unable to load pickup information. Refresh to retry.</p>:tab==="partners"?<>
   <div className="grid grid-cols-3 gap-2">{["active","requested","suspended"].map(status=><div key={status} className="rounded-lg bg-muted/50 p-3"><p className="text-xl font-bold">{(partners.data??[]).filter(p=>p.status===status).length}</p><p className="text-xs capitalize text-muted-foreground">{status} · listed</p></div>)}</div>
   {(partners.data??[]).length===0&&<p className="py-5 text-center text-sm text-muted-foreground">No partnerships yet. Browse approved stations to plan your pickup network.</p>}
   <div className="grid gap-2 xl:grid-cols-2">{(partners.data??[]).map(p=><article key={p.id} className="flex items-start gap-3 rounded-xl border border-border p-3"><Store size={20} className="shrink-0 text-primary"/><div className="min-w-0 flex-1"><h3 className="break-words text-sm font-semibold">{p.station_name||"Pickup station"}</h3><p className="text-xs text-muted-foreground">{p.station_code} · {new Date(p.requested_at).toLocaleDateString()}</p></div><span className="rounded-md bg-muted px-2 py-1 text-xs font-medium capitalize">{p.status}</span></article>)}</div>
   {(partners.data??[]).length===50&&<p className="text-xs text-muted-foreground">Showing the 50 most recent partnerships.</p>}
  </>:<>
   <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search station, town or region" aria-label="Search pickup stations"/>
   <p className="text-xs text-muted-foreground">Only approved stations are listed. A priced agreement is required before requesting a partnership. Requests and negotiation are not available in this interface yet.</p>
   {!visible.length&&<p className="py-5 text-center text-sm text-muted-foreground">No matching approved stations.</p>}
   <div className="grid gap-2 xl:grid-cols-2">{visible.map(st=><article key={st.station_code} className="space-y-2 rounded-xl border border-border p-3"><div className="flex items-start gap-3"><MapPin size={20} className="shrink-0 text-primary"/><div className="min-w-0"><h3 className="break-words text-sm font-bold">{st.business_name}</h3><p className="text-xs text-muted-foreground">{st.town}, {st.region} · {st.station_code}</p><p className="mt-1 break-words text-xs">{st.public_address}</p></div></div><div className="flex flex-wrap gap-1">{(st.collection_services??[]).map(service=><span key={service} className="rounded-md bg-muted px-2 py-1 text-xs">{service.replaceAll("_"," ")}</span>)}</div></article>)}</div>
  </>}
 </section>;
}
