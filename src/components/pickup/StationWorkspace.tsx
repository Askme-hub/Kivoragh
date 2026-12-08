import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { VerificationMark } from "@/components/VerificationMark";
import { ArrowLeft, ArrowRight, Building2, ClipboardList, Handshake, LayoutDashboard, MapPin, MessageCircle, PackageCheck, RefreshCw, Settings2, Users, Wallet, type LucideIcon } from "lucide-react";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { pickupDb } from "./ApprovedStationTools";

type Station=Database["public"]["Tables"]["pickup_stations"]["Row"];
export type StationTab="overview"|"profile"|"agreements"|"messages"|"team"|"parcels"|"wallet";
type Role="owner"|"manager"|"collection_agent";
const navigation: {id:StationTab;label:string;icon:LucideIcon;roles:Role[]}[]=[
  {id:"overview",label:"Overview",icon:LayoutDashboard,roles:["owner","manager","collection_agent"]},
  {id:"parcels",label:"Parcel receipt",icon:PackageCheck,roles:["owner","manager","collection_agent"]},
  {id:"profile",label:"Listing & branding",icon:Settings2,roles:["owner"]},
  {id:"agreements",label:"Agreements",icon:Handshake,roles:["owner","manager"]},
  {id:"messages",label:"Messages",icon:MessageCircle,roles:["owner","manager"]},
  {id:"team",label:"Team",icon:Users,roles:["owner","manager"]},
  {id:"wallet",label:"Earnings & wallet",icon:Wallet,roles:["owner"]},
];
export function StationWorkspace({station:s,role,tab,onTab,onBack,children}:{station:Station;role:Role;tab:StationTab;onTab:(t:StationTab)=>void;onBack:()=>void;children:ReactNode}){
  const items=navigation.filter(n=>n.roles.includes(role));
  const current=items.find(n=>n.id===tab)??items[0];
  return <section className="min-w-0 space-y-4">
    <header className="relative overflow-hidden rounded-3xl bg-[#123f2c] p-5 text-white sm:p-7">
      <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-28 size-72 rounded-full border-[36px] border-white/5"/>
      <button type="button" onClick={onBack} className="relative mb-4 flex min-h-10 items-center gap-2 text-sm font-semibold text-emerald-100"><ArrowLeft size={17}/> All stations</button>
      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1"><p className="flex flex-wrap items-center gap-2 text-xs font-bold tracking-wide text-emerald-200"><VerificationMark size={16}/> APPROVED COLLECTION POINT · {s.station_code}</p><h2 className="mt-2 break-words font-display text-2xl font-bold sm:text-3xl">{s.business_name}</h2><p className="mt-2 flex items-center gap-1.5 text-sm text-emerald-100"><MapPin size={16} className="shrink-0"/>{s.town}, {s.region}</p></div>
        <span className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold capitalize">{role.replaceAll("_"," ")}</span>
      </div>
    </header>
    <div className="grid min-w-0 gap-4 lg:grid-cols-[216px_minmax(0,1fr)]">
      <aside className="min-w-0 lg:sticky lg:top-5 lg:self-start">
        <nav aria-label="Pickup station sections" className="grid min-w-0 grid-cols-2 gap-1.5 rounded-2xl border border-border bg-card p-2 sm:grid-cols-3 lg:flex lg:flex-col">
          <p className="hidden px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:block">Station workspace</p>
          {items.map(({id,label,icon:Icon})=><button key={id} type="button" aria-pressed={current.id===id} onClick={()=>onTab(id)} className={`flex min-h-12 min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors sm:text-sm ${current.id===id?"bg-primary text-primary-foreground":"text-muted-foreground hover:bg-muted hover:text-foreground"}`}><Icon size={18} className="shrink-0"/><span className="min-w-0 break-words">{label}</span></button>)}
          <div className="hidden rounded-xl bg-muted/60 p-3 lg:block"><p className="text-xs font-bold">Your station</p><p className="mt-1 break-words text-xs text-muted-foreground">{s.station_code}</p><p className="mt-2 text-xs leading-relaxed text-muted-foreground">Parcel operations are release-gated until checkout and customer collection are ready.</p></div>
        </nav>
      </aside>
      <div className="min-w-0 space-y-4"><div className="flex items-center gap-2"><current.icon size={20} className="text-primary"/><h2 className="font-display text-xl font-bold">{current.label}</h2></div>{children}</div>
    </div>
  </section>;
}

const panel="rounded-2xl border border-border bg-card p-4 sm:p-5";
export function StationOverview({station:s,userId,role,onTab}:{station:Station;userId:string;role:Role;onTab:(tab:StationTab)=>void}){
  const commercial=role==="owner"||role==="manager";
  const q=useQuery({queryKey:["pickup-station-overview",userId,s.id,role],enabled:commercial,queryFn:async()=>{
    const results=await Promise.all([
      pickupDb.from("seller_pickup_partnerships").select("id",{count:"exact",head:true}).eq("station_id",s.id).eq("status","active"),
      pickupDb.from("seller_pickup_partnerships").select("id",{count:"exact",head:true}).eq("station_id",s.id).eq("status","requested"),
      pickupDb.from("pickup_conversations").select("id",{count:"exact",head:true}).eq("station_id",s.id).eq("closed",false),
      pickupDb.from("pickup_station_members").select("id",{count:"exact",head:true}).eq("station_id",s.id).eq("status","active"),
    ]);
    return results.map(r=>r.error?null:r.count??null);
  },refetchInterval:20000,refetchOnWindowFocus:"always"});
  const metrics=[{label:"Active partnerships",icon:Handshake,tab:"agreements"},{label:"Partnership requests",icon:ClipboardList,tab:"agreements"},{label:"Open conversations",icon:MessageCircle,tab:"messages"},{label:"Active team members",icon:Users,tab:"team"}] as const;
  return <div className="space-y-4">
    {commercial&&<>
      <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">Station activity</p><Button variant="outline" size="icon" aria-label="Refresh station activity" onClick={()=>void q.refetch()}><RefreshCw size={16} className={q.isFetching?"animate-spin":""}/></Button></div>
      <div className="grid grid-cols-2 gap-2 sm:gap-3">{metrics.map(({label,icon:Icon,tab},i)=><button key={label} type="button" onClick={()=>onTab(tab)} className={panel+" min-w-0 text-left transition-colors hover:border-primary/50"}><span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary"><Icon size={20}/></span>{q.isPending?<div className="mt-3 h-8 w-14 animate-pulse rounded-lg bg-muted"/>:<p className="mt-3 font-display text-2xl font-bold tabular-nums">{q.isError||q.data?.[i]==null?"—":q.data[i]}</p>}<p className="mt-1 break-words text-xs font-semibold sm:text-sm">{label}</p></button>)}</div>
      {(q.isError||q.data?.some(v=>v===null))&&<div role="alert" className="rounded-xl border border-border bg-card p-3 text-sm">Some activity counts are unavailable. <button type="button" className="font-semibold text-primary" onClick={()=>void q.refetch()}>Retry</button></div>}
      <section className={panel}><h3 className="font-display text-lg font-bold">Quick actions</h3><div className="mt-3 grid gap-2 sm:grid-cols-2">{navigation.filter(n=>n.id!=="overview"&&n.roles.includes(role)).map(({id,label,icon:Icon})=><button key={id} type="button" onClick={()=>onTab(id)} className="flex min-h-14 items-center gap-3 rounded-xl border border-border p-3 text-left hover:border-primary/50"><Icon size={20} className="shrink-0 text-primary"/><span className="min-w-0 flex-1 text-sm font-semibold">{label}</span><ArrowRight size={16} className="shrink-0 text-muted-foreground"/></button>)}</div></section>
    </>}
    <section className={panel+" space-y-4"}><h3 className="flex items-center gap-2 font-display text-lg font-bold"><Building2 size={20} className="text-primary"/> Station profile</h3>
      <dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-xs text-muted-foreground">Business address</dt><dd className="mt-1 break-words font-medium">{s.physical_address}</dd></div><div><dt className="text-xs text-muted-foreground">GhanaPost GPS</dt><dd className="mt-1 break-words font-medium">{s.ghanapost_gps||"Not provided"}</dd></div><div><dt className="text-xs text-muted-foreground">Declared parcel capacity</dt><dd className="mt-1 font-medium">{s.max_parcel_capacity} parcels</dd></div><div><dt className="text-xs text-muted-foreground">Operating days</dt><dd className="mt-1 font-medium capitalize">{s.operating_days.join(", ")}</dd></div></dl>
      <div className="border-t border-border pt-3"><p className="text-xs font-semibold text-muted-foreground">Registered services</p><div className="mt-2 flex flex-wrap gap-2">{s.collection_services.map(service=><span key={service} className="rounded-lg bg-muted px-3 py-2 text-xs font-medium capitalize">{service.replaceAll("_"," ")}</span>)}</div></div>
    </section>
    <section className={panel+" flex items-start gap-3"}><PackageCheck size={25} className="shrink-0 text-primary"/><div><h3 className="font-semibold">Parcel operations</h3><p className="mt-1 text-sm text-muted-foreground">Parcel receipt screens are available for preparation. Live dispatch and receipt remain locked pending checkout and collection controls.</p><Button className="mt-3" variant="outline" onClick={()=>onTab("parcels")}><PackageCheck size={16}/> Open parcel workspace</Button></div></section>
  </div>;
}
