import {useState,useRef} from "react";
import {useQuery} from "@tanstack/react-query";
import {Banknote,Package,MapPin} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {stationPoint} from "@/lib/pickup-location";

type Station={id:string;status:string;business_name:string;collection_services:string[];latitude:number|null;longitude:number|null};
type Listing={id:string;version_number:number;accepting_partnerships:boolean;public_phone:string;public_description:string;share_map_pin:boolean;small_parcel_fee:number;medium_parcel_fee:number;large_parcel_fee:number;cod_extra_fee:number|null;return_fee:number|null};
const fields=[["small","Small parcel"],["medium","Medium parcel"],["large","Large parcel"],["cod","COD service"],["returns","Return drop-off"]] as const;
type FeeKey=typeof fields[number][0];
function Editor({station,listing,max,onChanged}:{station:Station;listing:Listing|null;max:number;onChanged:()=>Promise<unknown>}){
 const [phone,setPhone]=useState(listing?.public_phone??"");
 const [description,setDescription]=useState(listing?.public_description??"");
 const [share,setShare]=useState(listing?.share_map_pin??false);
 const [fees,setFees]=useState<Record<FeeKey,string>>({small:listing?String(listing.small_parcel_fee):"",medium:listing?String(listing.medium_parcel_fee):"",large:listing?String(listing.large_parcel_fee):"",cod:listing?.cod_extra_fee==null?"":String(listing.cod_extra_fee),returns:listing?.return_fee==null?"":String(listing.return_fee)});
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[stale,setStale]=useState(false);
 const lock=useRef(false);
 const offered=(k:FeeKey)=>k==="cod"?station.collection_services.includes("cod_collection"):k==="returns"?station.collection_services.includes("returns_dropoff"):true;
 const pin=stationPoint(station.latitude,station.longitude);
 const validFee=(v:string)=>/^\d+(\.\d{1,2})?$/.test(v)&&Number(v)<=max;
 const valid=/^0\d{9}$/.test(phone)&&description.length<=500&&(!share||!!pin)&&station.collection_services.includes("parcel_collection")&&fields.every(([k])=>!offered(k)||((k==="cod"||k==="returns")&&fees[k]==="")||validFee(fees[k]));
 const optional=(k:FeeKey)=>offered(k)&&fees[k]!==""?Number(fees[k]):null;
 async function mutate(pause:boolean){
  if(lock.current||stale||(!pause&&!valid))return;
  if(!confirm(pause?"Pause this listing? Existing agreements will not be changed.":"Publish these public business details and rates? Existing agreed prices remain unchanged."))return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   const result=await (supabase as any).rpc(pause?"pickup_pause_listing":"pickup_publish_listing",pause?{_station_id:station.id}:{_station_id:station.id,_public_phone:phone,_small_fee:Number(fees.small),_medium_fee:Number(fees.medium),_large_fee:Number(fees.large),_cod_extra_fee:optional("cod"),_return_fee:optional("returns"),_description:description.trim(),_share_map_pin:share});
   if(result.error)throw result.error;
   setStale(true);setMessage(pause?"Listing paused.":"Pricing published.");
   await onChanged();
  }catch(e:any){setMessage(e?.message??"Could not confirm update. Refresh before trying again.");setStale(true);}
  finally{lock.current=false;setBusy(false);}
 }
 return <div className="min-w-0 space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
 <div className="flex flex-wrap justify-between gap-2"><h3 className="text-lg font-bold">Station service rates</h3><span className="text-xs text-muted-foreground">{listing?"Version "+listing.version_number+" · "+(listing.accepting_partnerships?"Accepting requests":"Paused"):"Not published"}</span></div>
 <p className="text-xs text-muted-foreground">Maximum per service: GH₵ {max.toFixed(2)}. Prices are in Ghana cedis per parcel/service, not carrier transport costs.</p>
 <div className="rounded-xl border border-border bg-background p-3"><p className="text-sm font-semibold">Current published rates</p><div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">{(["small","medium","large"] as const).map(k=><div key={k} className="rounded-lg border border-border bg-card p-3"><Package size={20} className="text-primary"/><p className="mt-2 text-xs capitalize text-muted-foreground">{k} parcel</p><p className="text-lg font-bold">{listing?"GH₵ "+Number(k==="small"?listing.small_parcel_fee:k==="medium"?listing.medium_parcel_fee:listing.large_parcel_fee).toFixed(2):"Not set"}</p></div>)}</div></div><h4 className="font-semibold">Public listing details</h4><label className="block text-xs font-semibold">Public business phone<Input className="mt-1 min-h-11" inputMode="tel" value={phone} maxLength={10} disabled={busy||stale} onChange={e=>setPhone(e.target.value)}/></label>
 <label className="block text-xs font-semibold">Public description<textarea value={description} maxLength={500} rows={3} disabled={busy||stale} onChange={e=>setDescription(e.target.value)} className="mt-1 w-full rounded border border-border bg-background p-2 text-sm"/></label>
 <h4 className="font-semibold">Proposed listing rates</h4><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{fields.filter(([k])=>offered(k)).map(([k,label])=><label className="block text-xs font-semibold" key={k}>{label} (GH₵){k==="cod"||k==="returns"?" · optional":""}<Input className="mt-1 min-h-11" value={fees[k]} inputMode="decimal" placeholder={k==="cod"||k==="returns"?"Not offered":"0.00"} disabled={busy||stale} onChange={e=>setFees(f=>({...f,[k]:e.target.value}))}/></label>)}</div>
 <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={share} disabled={busy||stale||!pin} onChange={e=>setShare(e.target.checked)}/>Share my exact public collection point with approved sellers.</label>
 <p className="flex items-start gap-2 text-xs text-muted-foreground"><MapPin size={16} className="shrink-0"/>{share?"Your location pin will be shared with eligible sellers when published.":"Your exact pin is not shared through this listing."}</p><p className="text-xs text-muted-foreground">COD and parcel operations remain subject to platform activation. Publishing rates does not enable payment or collection. After suspension, republish to accept new requests.</p>
 {message&&<p role="status" className="text-sm">{message}</p>}
 <div className="flex flex-wrap gap-2"><Button type="button" className="min-h-11" disabled={busy||stale||!valid} onClick={()=>mutate(false)}>{busy?"Saving…":"Publish rates"}</Button>{listing?.accepting_partnerships&&<Button type="button" variant="outline" disabled={busy||stale} onClick={()=>mutate(true)}>Pause listing</Button>}</div>
 </div>;
}
export function PickupStationPricing({station,userId,initiallyOpen=false}:{station:Station;userId:string;initiallyOpen?:boolean}){
 const [open,setOpen]=useState(initiallyOpen),[revision,setRevision]=useState(0);
 const q=useQuery({queryKey:["pickup-owner-listing",userId,station.id],enabled:open&&station.status==="approved",retry:false,queryFn:async()=>{
 const [l,s]=await Promise.all([(supabase as any).from("pickup_station_listing_versions").select("id,version_number,accepting_partnerships,public_phone,public_description,share_map_pin,small_parcel_fee,medium_parcel_fee,large_parcel_fee,cod_extra_fee,return_fee").eq("station_id",station.id).order("version_number",{ascending:false}).limit(1).maybeSingle(),(supabase as any).rpc("pickup_owner_fee_limit",{_station_id:station.id})]);
 if(l.error)throw l.error;if(s.error)throw s.error;
 const max=Number(s.data);if(s.data==null||!Number.isFinite(max)||max<0||max>1000)throw new Error("Fee limit unavailable");
 return {listing:l.data as Listing|null,max};
 }});
 if(station.status!=="approved")return null;
 return <div className="space-y-3"><Button type="button" variant="outline" onClick={()=>setOpen(v=>!v)}><Banknote size={16}/>{open?"Close pricing":"Manage service pricing"}</Button>{open&&(q.isPending?<p role="status" className="text-xs">Loading published rates…</p>:q.isError?<div className="space-y-2"><p role="alert" className="text-xs text-destructive">Unable to verify existing rates or the administrator fee limit. Publishing is unavailable.</p><Button variant="outline" onClick={()=>q.refetch()}>Retry</Button></div>:q.data?<><Button size="sm" variant="ghost" disabled={q.isFetching} onClick={async()=>{const r=await q.refetch();if(r.isSuccess)setRevision(v=>v+1);}}>Reload published rates</Button><Editor key={(q.data.listing?.id??"new")+":"+revision} station={station} listing={q.data.listing} max={q.data.max} onChanged={async()=>{await q.refetch();}}/></>:null)}</div>;
}
