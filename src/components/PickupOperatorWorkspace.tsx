import { useState,useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin,PackageCheck,Plus,Clock,RefreshCw,Store } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const days=["mon","tue","wed","thu","fri","sat","sun"];
const regions=["Greater Accra","Ashanti","Central","Eastern","Western","Western North","Volta","Oti","Bono","Bono East","Ahafo","Northern","North East","Savannah","Upper East","Upper West"];
const services=[["parcel_collection","Parcel collection"],["returns_dropoff","Return drop-off"],["seller_dropoff","Seller drop-off"],["cod_collection","COD collection (subject to future activation)"]];
type Station={id:string;station_code:string;business_name:string;contact_phone:string;alt_phone:string|null;email:string|null;region:string;district:string;town:string;community:string|null;physical_address:string;ghanapost_gps:string|null;latitude:number|null;longitude:number|null;logo_url:string|null;photo_urls:string[];opening_hours:Record<string,string>;operating_days:string[];max_parcel_capacity:number;collection_services:string[];status:string;review_reason:string|null;suspension_reason:string|null};
type Draft=Omit<Station,"id"|"station_code"|"status"|"review_reason"|"suspension_reason">;
const empty=():Draft=>({business_name:"",contact_phone:"",alt_phone:null,email:null,region:"",district:"",town:"",community:null,physical_address:"",ghanapost_gps:null,latitude:null,longitude:null,logo_url:null,photo_urls:[],opening_hours:{},operating_days:[],max_parcel_capacity:50,collection_services:["parcel_collection"]});
async function rpc(name:string,args:Record<string,unknown>){const {data,error}=await(supabase as any).rpc(name,args);if(error)throw error;return data;}
function StationForm({station,onDone,onCancel}:{station:Station|null;onDone:()=>Promise<unknown>;onCancel:()=>void}){
 const [draft,setDraft]=useState<Draft>(()=>station?{business_name:station.business_name,contact_phone:station.contact_phone,alt_phone:station.alt_phone,email:station.email,region:station.region,district:station.district,town:station.town,community:station.community,physical_address:station.physical_address,ghanapost_gps:station.ghanapost_gps,latitude:station.latitude,longitude:station.longitude,logo_url:station.logo_url,photo_urls:station.photo_urls,opening_hours:station.opening_hours,operating_days:station.operating_days,max_parcel_capacity:station.max_parcel_capacity,collection_services:station.collection_services}:empty());
 const [savedId,setSavedId]=useState(station?.id??null);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 function update<K extends keyof Draft>(key:K,value:Draft[K]){setDraft(d=>({...d,[key]:value}));}
 const valid=draft.business_name.trim().length>=2&&draft.business_name.trim().length<=120&&/^0[0-9]{9}$/.test(draft.contact_phone)&&regions.includes(draft.region)&&!!draft.district.trim()&&!!draft.town.trim()&&!!draft.physical_address.trim()&&draft.physical_address.length<=300&&Number.isInteger(draft.max_parcel_capacity)&&draft.max_parcel_capacity>=1&&draft.max_parcel_capacity<=100000;
 const ready=valid&&draft.operating_days.length>0&&draft.collection_services.length>0&&draft.operating_days.every(d=>/^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$/.test(draft.opening_hours[d]??"")&&(draft.opening_hours[d]??"").slice(0,5)<(draft.opening_hours[d]??"").slice(6));
 async function save(submit:boolean){
  if(lock.current||!valid||(submit&&!ready))return;
  if(submit&&!confirm("Submit this station application for administrator review?"))return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   const id=await rpc("pickup_save_application",{_station_id:savedId,_data:draft});
   if(typeof id!=="string")throw new Error("Application saved status could not be confirmed. Refresh before retrying.");
   setSavedId(id);
   if(submit)await rpc("pickup_submit_application",{_station_id:id});
   await onDone();
  }catch(e:any){setMessage(e?.message||"Unable to save application. Try again.");}
  finally{lock.current=false;setBusy(false);}
 }
 const field=(label:string,key:"business_name"|"contact_phone"|"district"|"town"|"physical_address"|"community"|"ghanapost_gps"|"email"|"alt_phone",max=120)=><label className="block text-xs font-semibold">{label}<Input className="mt-1" maxLength={max} disabled={busy} value={draft[key]??""} onChange={e=>update(key,e.target.value)}/></label>;
 return <div className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6">
 <h2 className="text-lg font-bold">{station?"Edit station application":"Register a pickup station"}</h2>
 <div className="grid gap-3 sm:grid-cols-2">{field("Business name *","business_name")}{field("Business phone (10 digits) *","contact_phone",10)}{field("Alternative phone","alt_phone",10)}{field("Email","email",200)}
 <label className="block text-xs font-semibold">Region *<select disabled={busy} value={draft.region} onChange={e=>update("region",e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm"><option value="">Select region</option>{regions.map(r=><option key={r}>{r}</option>)}</select></label>
 {field("District *","district")}{field("Town *","town")}{field("Community","community")}{field("Physical address *","physical_address",300)}{field("GhanaPost GPS","ghanapost_gps",20)}</div>
 <label className="block text-xs font-semibold">Maximum parcel capacity *<Input type="number" min={1} max={100000} disabled={busy} value={draft.max_parcel_capacity} onChange={e=>update("max_parcel_capacity",Number(e.target.value))}/></label>
 <div className="space-y-2"><h3 className="text-sm font-bold">Operating hours</h3><p className="text-xs text-muted-foreground">Choose each operating day and enter opening and closing times in 24-hour format.</p>{days.map(day=>{const checked=draft.operating_days.includes(day);const hours=draft.opening_hours[day]??"08:00-18:00";return <div key={day} className="flex flex-wrap items-center gap-2 text-xs"><label className="flex min-w-20 items-center gap-2 capitalize"><input type="checkbox" disabled={busy} checked={checked} onChange={e=>setDraft(d=>{const h={...d.opening_hours};if(e.target.checked)h[day]=hours;else delete h[day];return {...d,opening_hours:h,operating_days:e.target.checked?[...d.operating_days,day]:d.operating_days.filter(x=>x!==day)};})}/>{day}</label>{checked&&<><input aria-label={day+" opening"} type="time" disabled={busy} className="rounded border border-border bg-background p-2" value={hours.slice(0,5)} onChange={e=>update("opening_hours",{...draft.opening_hours,[day]:e.target.value+"-"+hours.slice(6)})}/><span>to</span><input aria-label={day+" closing"} type="time" disabled={busy} className="rounded border border-border bg-background p-2" value={hours.slice(6)} onChange={e=>update("opening_hours",{...draft.opening_hours,[day]:hours.slice(0,5)+"-"+e.target.value})}/></>}</div>})}</div>
 <div className="space-y-2"><h3 className="text-sm font-bold">Station services</h3>{services.map(([id,label])=><label key={id} className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={busy} checked={draft.collection_services.includes(id)} onChange={e=>update("collection_services",e.target.checked?[...draft.collection_services,id]:draft.collection_services.filter(x=>x!==id))}/>{label}</label>)}</div>
 <p className="text-xs text-muted-foreground">Approval is required before publishing rates or receiving parcels. Registering a service does not enable COD checkout.</p>
 {message&&<p role="alert" className="rounded-lg bg-muted p-3 text-sm">{message}</p>}
 <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Back</Button><Button type="button" variant="outline" disabled={busy||!valid} onClick={()=>save(false)}>Save draft</Button><Button type="button" disabled={busy||!ready} onClick={()=>save(true)}>{busy?"Saving…":"Submit for review"}</Button></div>
 </div>;
}
export function PickupOperatorWorkspace({userId}:{userId:string}){
 const [editing,setEditing]=useState<Station|null|undefined>(undefined);
 const q=useQuery({queryKey:["pickup-owned-stations",userId],retry:false,refetchInterval:60000,queryFn:async()=>{const {data,error}=await(supabase as any).from("pickup_stations").select("id,station_code,business_name,contact_phone,alt_phone,email,region,district,town,community,physical_address,ghanapost_gps,latitude,longitude,logo_url,photo_urls,opening_hours,operating_days,max_parcel_capacity,collection_services,status,review_reason,suspension_reason").eq("owner_user_id",userId).order("created_at",{ascending:false});if(error)throw error;return(data??[]) as Station[];}});
 const rows=q.data??[];
 return <section className="mx-auto w-full max-w-5xl space-y-4 px-3 py-5 sm:px-6">
 <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-card border border-border p-4"><img src="/portal-brand/pickup-192-v2.png" alt="" className="size-12 rounded-xl"/><div className="min-w-0 flex-1"><h1 className="text-xl font-bold">Kivora Pickup</h1><p className="text-xs text-muted-foreground">Station owner workspace · Onboarding</p></div><Button variant="outline" size="sm" disabled={q.isFetching} onClick={()=>q.refetch()}><RefreshCw size={16}/>Refresh</Button><Button variant="outline" size="sm" onClick={async()=>{const {error}=await supabase.auth.signOut({scope:"local"});if(error)alert("Unable to sign out. Try again.");}}>Sign out</Button></div>
 {editing!==undefined?<StationForm key={editing?.id??"new"} station={editing} onCancel={()=>{setEditing(undefined);void q.refetch();}} onDone={async()=>{await q.refetch();setEditing(undefined);}}/>:<>
 <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-bold">My stations</h2><p className="text-xs text-muted-foreground">Register and track your pickup applications.</p></div><Button type="button" disabled={!q.isSuccess||rows.some(s=>["draft","pending_review"].includes(s.status))} onClick={()=>setEditing(null)}><Plus size={16}/>Register station</Button></div>
 {q.isPending?<div role="status" className="h-32 animate-pulse rounded-xl bg-muted"/>:q.isError?<p className="rounded-lg border border-border p-4 text-sm text-destructive">Unable to load your stations. Refresh to retry.</p>:rows.length===0?<div className="rounded-xl border border-dashed border-border p-8 text-center"><Store className="mx-auto text-primary" size={32}/><h3 className="mt-3 font-bold">Become a pickup partner</h3><p className="mt-1 text-sm text-muted-foreground">Register a physical collection point to join Kivora's pickup network.</p></div>:<div className="grid gap-3 sm:grid-cols-2">{rows.map(s=><article key={s.id} className="space-y-3 rounded-xl border border-border bg-card p-4"><div className="flex gap-2"><MapPin className="shrink-0 text-primary" size={20}/><div className="min-w-0 flex-1"><h3 className="break-words font-bold">{s.business_name}</h3><p className="text-xs text-muted-foreground">{s.station_code} · {s.town}, {s.region}</p></div><span className="rounded-md bg-muted px-2 py-1 text-xs capitalize">{s.status.replaceAll("_"," ")}</span></div><p className="text-xs">{s.physical_address}</p><p className="text-xs text-muted-foreground">Capacity: {s.max_parcel_capacity} parcels</p>{s.review_reason&&<p className="rounded bg-muted p-2 text-sm">Review feedback: {s.review_reason}</p>}{s.suspension_reason&&<p className="rounded bg-muted p-2 text-sm">Suspension reason: {s.suspension_reason}</p>}{["draft","rejected"].includes(s.status)&&<Button variant="outline" type="button" onClick={()=>setEditing(s)}>Edit application</Button>}{s.status==="pending_review"&&<p className="flex gap-2 text-xs text-muted-foreground"><Clock size={15}/>Awaiting administrator review</p>}{s.status==="approved"&&<p className="flex gap-2 text-xs text-muted-foreground"><PackageCheck size={15}/>Approved. Pricing and parcel interfaces are coming next.</p>}</article>)}</div>}
 <p className="text-xs text-muted-foreground">This phase supports station owners. Staff access, listing prices, partnerships, parcel collection and finances will be added separately.</p>
 </>}
 </section>;
}
