import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { VerificationMark } from "@/components/VerificationMark";
import { VERIFICATION_BADGE_MARKUP } from "@/lib/verification-brand";
import { Download, PauseCircle, QrCode, Store, AlertCircle } from "lucide-react";
import QRCode from "qrcode";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

// Narrow adapter for 0041–0044 until the generated database types are refreshed.
// All access still uses the logged-in user's session and the database RPC/RLS rules.
export const pickupDb = supabase as unknown as SupabaseClient;
type Station = Database["public"]["Tables"]["pickup_stations"]["Row"];
type Listing = {id:string;version_number:number;accepting_partnerships:boolean;public_phone:string;public_description:string;share_map_pin:boolean;small_parcel_fee:number;medium_parcel_fee:number;large_parcel_fee:number;cod_extra_fee:number|null;return_fee:number|null};
export const pickupError=(e:unknown)=>e&&typeof e==="object"&&"message" in e?String(e.message):"Request failed. Please retry.";
export const feeText=(n:number)=>"GH₵ "+Number(n).toFixed(2);
const field="mt-1 w-full min-h-11 rounded-xl border border-input bg-background px-3 py-2 text-sm";
const panel="rounded-2xl border border-border bg-card p-4 sm:p-5";
const xml=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
export const verificationUrl=(token:string)=>"https://pickup.kivoragh.shop/portal?verify="+encodeURIComponent("kps-"+token);

export function ApprovedStationTools({station:s}:{station:Station}){
  const qc=useQueryClient();
  const q=useQuery({queryKey:["pickup-listing",s.owner_user_id,s.id],queryFn:async()=>{
    const r=await pickupDb.from("pickup_station_listing_versions").select("id,version_number,accepting_partnerships,public_phone,public_description,share_map_pin,small_parcel_fee,medium_parcel_fee,large_parcel_fee,cod_extra_fee,return_fee").eq("station_id",s.id).order("version_number",{ascending:false}).limit(1).maybeSingle();
    if(r.error)throw r.error;return r.data as Listing|null;
  }});
  const [edit,setEdit]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [consent,setConsent]=useState(false);
  async function publish(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy)return;
    const f=new FormData(event.currentTarget);
    const optional=(k:string)=>String(f.get(k)??"").trim()===""?null:Number(f.get(k));
    setBusy(true);setError("");setNotice("");
    try{
      const r=await pickupDb.rpc("pickup_publish_listing",{_station_id:s.id,_public_phone:String(f.get("phone")??"").trim(),_small_fee:optional("small"),_medium_fee:optional("medium"),_large_fee:optional("large"),_cod_extra_fee:optional("cod"),_return_fee:optional("return"),_description:String(f.get("description")??""),_share_map_pin:f.get("map")==="on"});
      if(r.error)throw r.error;
      await qc.invalidateQueries({queryKey:["pickup-listing",s.owner_user_id,s.id]});setEdit(false);setNotice("Listing published. Approved sellers can discover your station if its current rates satisfy the administrator limit.");
    }catch(e){setError(pickupError(e));}finally{setBusy(false);}
  }
  async function pause(){
    if(busy)return;setBusy(true);setError("");setNotice("");
    try{const r=await pickupDb.rpc("pickup_pause_listing",{_station_id:s.id});if(r.error)throw r.error;await qc.invalidateQueries({queryKey:["pickup-listing",s.owner_user_id,s.id]});setNotice("New partnership discovery paused.");}catch(e){setError(pickupError(e));}finally{setBusy(false);}
  }
  async function downloadBanner(){
    if(busy||!consent)return;
    setBusy(true);setError("");setNotice("");
    try{
      const r=await pickupDb.rpc("pickup_issue_verification_token",{_station_id:s.id});if(r.error)throw r.error;
      if(typeof r.data!=="string"||!/^[a-f0-9]{32}$/.test(r.data))throw Error("Invalid verification token");
      const qr=QRCode.create(verificationUrl(r.data),{errorCorrectionLevel:"H"});
      const n=qr.modules.size;const quiet=4;const unit=420/(n+quiet*2);
      let path="";
      for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.modules.get(y,x))path+="M"+(x+quiet)+" "+(y+quiet)+"h1v1h-1z";
      const name=xml(s.business_name);const loc=xml(s.town+", "+s.region);const code=xml(s.station_code);
      const nameSize=Math.min(92,Math.floor(1420/Math.max(1,s.business_name.length)*1.65));
      const locationSize=Math.min(50,Math.floor(1420/Math.max(1,(s.town+s.region).length+2)*1.6));
      const svg='<svg xmlns="http://www.w3.org/2000/svg" width="48in" height="36in" viewBox="0 0 1920 1440"><rect width="1920" height="1440" fill="#14532d"/><path d="M0 0H1920V310H0Z" fill="#166534"/><g transform="translate(110 77) scale(1.45)">'+VERIFICATION_BADGE_MARKUP+'</g><g font-family="Arial,sans-serif" text-anchor="middle"><text x="960" y="150" fill="#fff" font-size="118" font-weight="900">KIVORA PICKUP</text><text x="960" y="244" fill="#dcfce7" font-size="53" font-weight="700">OFFICIAL COLLECTION POINT</text><rect x="75" y="345" width="1770" height="940" rx="38" fill="#fff"/><text x="960" y="477" fill="#14532d" font-size="'+nameSize+'" font-weight="800">'+name+'</text><text x="960" y="555" fill="#334155" font-size="'+locationSize+'">'+loc+'</text><text x="960" y="657" fill="#14532d" font-size="74" font-weight="800">'+code+'</text><g transform="translate(750 680) scale('+unit+')"><rect width="'+(n+8)+'" height="'+(n+8)+'" fill="#fff"/><path d="'+path+'" fill="#000"/></g><text x="960" y="1167" fill="#14532d" font-size="47" font-weight="700">SCAN TO VERIFY THIS STATION</text><text x="960" y="1230" fill="#334155" font-size="28">Match the station name, code and address before collection.</text><text x="960" y="1380" fill="#fff" font-size="52" font-weight="700">kivoragh.shop</text></g></svg>';
      const url=URL.createObjectURL(new Blob([svg],{type:"image/svg+xml;charset=utf-8"}));
      const a=document.createElement("a");a.href=url;a.download=s.station_code+"-pickup-banner.svg";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
      setNotice("Banner generated. Check the QR on the deployed verification page before printing.");
    }catch(e){setError(pickupError(e));}finally{setBusy(false);}
  }
  const latest=q.data;
  return <div className="space-y-3">
    <section className={panel+" space-y-3"}>
      <h3 className="flex items-center gap-2 font-bold"><Store size={19} className="text-primary"/> Seller marketplace listing</h3>
      <p className="text-sm text-muted-foreground">Publish your business contact and handling fees. Transport costs are separate; existing agreements will not change.</p>
      {q.isPending?<p role="status">Loading listing…</p>:q.isError?<Button variant="outline" onClick={()=>void q.refetch()}>Retry listing</Button>:<>
        {latest&&<div className="rounded-xl bg-muted p-3 text-sm"><p className="font-semibold">Latest advertised version {latest.version_number} · {latest.accepting_partnerships?"Published":"Paused"}</p><p className="mt-1">Small {feeText(latest.small_parcel_fee)} · Medium {feeText(latest.medium_parcel_fee)} · Large {feeText(latest.large_parcel_fee)}</p><p className="text-xs mt-1 text-muted-foreground">A fee-limit change or suspension may hide this version. Republish after reactivation.</p></div>}
        {!edit&&<div className="flex flex-wrap gap-2"><Button onClick={()=>setEdit(true)}>{latest?"Edit / republish rates":"Publish my station"}</Button>{latest?.accepting_partnerships&&<Button disabled={busy} variant="outline" onClick={()=>void pause()}><PauseCircle size={16}/> Pause listing</Button>}</div>}
        {edit&&<form onSubmit={publish} className="space-y-3"><fieldset disabled={busy} className="space-y-3"><label className="block text-sm font-medium">Public business phone<input name="phone" type="tel" pattern="0[0-9]{9}" required defaultValue={latest?.public_phone??""} className={field}/></label><p className="text-xs text-muted-foreground">This phone number will be visible to approved sellers. Use a business contact number you consent to share.</p><div className="grid grid-cols-2 gap-3">{[["small","Small parcel",latest?.small_parcel_fee],["medium","Medium parcel",latest?.medium_parcel_fee],["large","Large parcel",latest?.large_parcel_fee],...(s.collection_services.includes("cod_collection")?[["cod","COD extra (optional)",latest?.cod_extra_fee]]:[]),...(s.collection_services.includes("returns_dropoff")?[["return","Return (optional)",latest?.return_fee]]:[])].map(([key,title,value])=><label key={String(key)} className="text-sm font-medium">{title} (GHS)<input name={String(key)} type="number" min="0" max="1000" step="0.01" required={["small","medium","large"].includes(String(key))} defaultValue={value??""} className={field}/></label>)}</div><label className="block text-sm font-medium">Business description<textarea name="description" maxLength={500} defaultValue={latest?.public_description??""} className={field}/></label>{s.latitude!=null&&s.longitude!=null&&<label className="flex gap-2 text-sm"><input type="checkbox" name="map" defaultChecked={latest?.share_map_pin??false}/> Share my business map coordinates with sellers</label>}</fieldset><div className="flex gap-2"><Button disabled={busy} type="submit">Publish rates</Button><Button disabled={busy} type="button" variant="outline" onClick={()=>setEdit(false)}>Cancel</Button></div></form>}
      </>}
    </section>
    <section className={panel+" space-y-3"}><h3 className="flex items-center gap-2 font-bold"><QrCode size={19} className="text-primary"/> Official station branding</h3><p className="text-sm text-muted-foreground">Generate a 48 × 36 inch scalable SVG banner with your station name, unique code and functional verification QR.</p><div className="rounded-xl bg-[#14532d] p-4 text-center text-white"><VerificationMark className="mx-auto block" size={28}/><p className="mt-2 text-xl font-extrabold">KIVORA PICKUP</p><p className="text-xs font-bold">OFFICIAL COLLECTION POINT</p><p className="mt-3 break-words font-bold">{s.business_name}</p><p className="text-lg">{s.station_code}</p><p className="text-xs mt-1 text-emerald-100">QR generated in the downloaded banner</p></div><label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I agree to make this approved business name, station code and physical business address publicly verifiable through the printed QR.</label><Button disabled={busy||!consent} onClick={()=>void downloadBanner()}><Download size={16}/> {busy?"Processing…":"Download banner SVG"}</Button><p className="text-xs text-muted-foreground">A QR confirms current station approval only, not payment authorization. Verify before printing. A copied sign does not prove that a different address is approved.</p></section>
    {error&&<p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    {notice&&<p role="status" className="rounded-xl bg-muted p-3 text-sm">{notice}</p>}
  </div>;
}

type Verification={verified:boolean;station_code?:string;business_name?:string;town?:string;region?:string;district?:string;public_address?:string;ghanapost_gps?:string|null};
export function PublicStationVerification({token}:{token:string}){
  const [result,setResult]=useState<Verification|null>(null);
  const [error,setError]=useState(false);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let active=true;setResult(null);setError(false);
    if(!/^[a-f0-9]{32}$/.test(token)){setResult({verified:false});return;}
    if(!navigator.onLine){setError(true);return;}
    pickupDb.rpc("pickup_verify_public_station",{_token:token}).then(r=>{
      if(!active)return;if(r.error||!r.data||typeof r.data.verified!=="boolean"){setError(true);return;}
      setResult(r.data as Verification);
    },()=>{if(active)setError(true);});
    return ()=>{active=false;};
  },[token,revision]);
  useEffect(()=>{
    const refresh=()=>setRevision(x=>x+1);
    const offline=()=>{setResult(null);setError(true);refresh();};
    window.addEventListener("focus",refresh);window.addEventListener("online",refresh);window.addEventListener("offline",offline);
    const timer=setInterval(refresh,30000);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("online",refresh);window.removeEventListener("offline",offline);};
  },[]);
  return <main className="mx-auto max-w-lg px-4 py-10"><div className={panel+" text-center space-y-4"}><img src="/portal-brand/pickup-192-v2.png" alt="Kivora Pickup" className="mx-auto size-14 rounded-xl"/><h1 className="font-display text-2xl font-bold">Station verification</h1>
    {error?<><AlertCircle className="mx-auto text-destructive" size={40}/><p role="alert">Unable to check the current approval status. Do not rely on an offline or failed check.</p></>:!result?<p role="status">Checking current approval…</p>:result.verified?<><VerificationMark className="mx-auto block" size={48}/><h2 className="text-xl font-bold text-foreground">Currently approved</h2><p className="text-lg font-bold break-words">{result.business_name}</p><p className="font-mono">{result.station_code}</p><p className="break-words text-sm">{result.public_address}<br/>{result.town}, {result.district}, {result.region}{result.ghanapost_gps&&<><br/>GPS: {result.ghanapost_gps}</>}</p><p className="text-sm text-muted-foreground">Compare this address with the physical collection point. This check does not authorize payment or confirm any parcel.</p></>:<><AlertCircle className="mx-auto text-destructive" size={40}/><h2 className="text-xl font-bold">Station not verified</h2><p className="text-sm">This QR is unknown or the station is not currently approved.</p></>}
    <Button variant="outline" onClick={()=>setRevision(x=>x+1)}>Check again</Button>
  </div></main>;
}
