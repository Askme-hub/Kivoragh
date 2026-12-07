import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Barcode, CheckCircle2, Download, Loader2, Package, QrCode, RefreshCw, ScanBarcode, Search, Truck } from "lucide-react";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { BarcodeScanner } from "@/components/pos/BarcodeScanner";
import { pickupDb, pickupError, feeText } from "./ApprovedStationTools";

type Parcel={id:string;barcode:string;status:"prepared"|"dispatched"|"received"|"collected";collected_at?:string|null;parcel_size:string;created_at:string;dispatched_at:string|null;received_at:string|null;order_number?:string;handling_fee?:number;station_name?:string;station_code?:string;station_address?:string;station_town?:string;station_region?:string};
type Workspace={enabled:boolean;collection_enabled:boolean;parcels:Parcel[]};
const pageSize=25;
const panel="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5";
const field="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 py-2 text-sm";
const validCode=(s:string)=>/^KVP-[a-f0-9]{32}$/.test(s);
const time=(s:string|null)=>s?new Date(s).toLocaleString("en-GH"):"—";
const xml=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
function downloadLabel(p:Parcel){
  if(!validCode(p.barcode))throw Error("Invalid parcel code");
  const q=QRCode.create(p.barcode,{errorCorrectionLevel:"M"}).modules;
  const unit=4,side=(q.size+8)*unit;
  const cells:string[]=[];
  for(let y=0;y<q.size;y++)for(let x=0;x<q.size;x++)if(q.get(y,x))cells.push(`<rect x="${(x+4)*unit}" y="${(y+4)*unit}" width="${unit}" height="${unit}"/>`);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="150mm" viewBox="0 0 400 600"><rect width="400" height="600" fill="white"/><g font-family="Arial,sans-serif" fill="#111"><text x="200" y="42" text-anchor="middle" font-size="26" font-weight="bold">KIVORA PICKUP</text><text x="200" y="72" text-anchor="middle" font-size="16">PARCEL IDENTIFICATION</text><g transform="translate(${(400-side)/2},92)">${cells.join("")}</g><text x="200" y="${108+side}" text-anchor="middle" font-size="13" font-family="monospace">${xml(p.barcode)}</text><text x="20" y="390" font-size="18" font-weight="bold">Station: ${xml(p.station_code??"")}</text><text x="20" y="420" font-size="15">${xml((p.station_name??"").slice(0,40))}</text><text x="20" y="445" font-size="14">${xml((p.station_town??"").slice(0,35))}</text><text x="20" y="475" font-size="15">Parcel size: ${xml(p.parcel_size)}</text><text x="20" y="520" font-size="13">Scan to record station receipt.</text><text x="20" y="542" font-size="13">Not proof of payment or collection authorization.</text><text x="20" y="575" font-size="12">kivoragh.shop</text></g></svg>`;
  const url=URL.createObjectURL(new Blob([svg],{type:"image/svg+xml"}));
  const a=document.createElement("a");a.href=url;a.download=p.barcode+".svg";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function ParcelCard({p,seller,enabled,busy,onDispatch}:{p:Parcel;seller:boolean;enabled:boolean;busy:boolean;onDispatch:(p:Parcel)=>void}){
  const [qr,setQr]=useState("");const [show,setShow]=useState(false);const [err,setErr]=useState("");
  useEffect(()=>{let live=true;setQr("");if(show&&validCode(p.barcode))void QRCode.toDataURL(p.barcode,{width:220,margin:4,errorCorrectionLevel:"M"}).then(v=>{if(live)setQr(v)}).catch(()=>{if(live)setErr("Unable to generate QR.")});return()=>{live=false};},[show,p.barcode]);
  return <article className={panel+" space-y-3"}>
    <div className="flex flex-wrap items-start justify-between gap-2"><div className="flex min-w-0 items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Package size={22}/></span><div className="min-w-0"><h3 className="break-all text-sm font-bold">{seller?p.order_number:p.barcode}</h3>{seller&&<p className="mt-1 break-words text-xs text-muted-foreground">{p.station_name} · {p.station_code}</p>}<p className="mt-1 text-xs capitalize text-muted-foreground">{p.parcel_size} parcel</p></div></div><span className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize ${(p.status==="received"||p.status==="collected")?"bg-emerald-500/10 text-emerald-700 dark:text-emerald-300":"bg-muted text-muted-foreground"}`}>{p.status}</span></div>
    {seller&&<><p className="break-words text-sm">{p.station_address}, {p.station_town}, {p.station_region}</p><p className="text-sm text-muted-foreground">Agreed handling fee <strong className="text-foreground">{p.handling_fee==null?"—":feeText(p.handling_fee)}</strong></p><p className="break-all font-mono text-xs text-muted-foreground">{p.barcode}</p></>}
    <dl className="grid gap-2 text-xs sm:grid-cols-2"><div><dt className="text-muted-foreground">Dispatched</dt><dd>{time(p.dispatched_at)}</dd></div><div><dt className="text-muted-foreground">Received at station</dt><dd>{time(p.received_at)}</dd></div>{p.collected_at&&<div><dt className="text-muted-foreground">Collection recorded</dt><dd>{time(p.collected_at)}</dd></div>}</dl>
    {seller&&<div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>setShow(s=>!s)}><QrCode size={16}/> {show?"Hide label":"View label"}</Button><Button variant="outline" disabled={!enabled} onClick={()=>{try{downloadLabel(p)}catch(e){setErr(pickupError(e))}}}><Download size={16}/> 100 × 150 mm label</Button>{p.status==="prepared"&&<Button disabled={!enabled||busy} onClick={()=>onDispatch(p)}><Truck size={16}/> Dispatch</Button>}</div>}
    {show&&<div className="rounded-xl border border-border bg-white p-3 text-center text-black">{qr?<img src={qr} className="mx-auto size-44 max-w-full" alt="Parcel identification QR"/>:<p>Generating QR…</p>}<p className="break-all font-mono text-xs">{p.barcode}</p><p className="mt-1 text-xs">Identification only · not collection authorization</p></div>}
    {err&&<p role="alert" className="text-sm text-destructive">{err}</p>}
  </article>;
}
export function PickupParcelWorkspace({userId,stationId,stationName}:{userId:string;stationId?:string;stationName?:string}){
  const seller=!stationId;const qc=useQueryClient();
  const [filter,setFilter]=useState("");const [input,setInput]=useState("");const [query,setQuery]=useState("");const [page,setPage]=useState(0);
  const [collectionMode,setCollectionMode]=useState(false);const [collectionCode,setCollectionCode]=useState("");
  const [barcode,setBarcode]=useState("");const [camera,setCamera]=useState(false);const [busy,setBusy]=useState(false);const lock=useRef(false);
  const [error,setError]=useState("");const [notice,setNotice]=useState("");
  const q=useQuery({queryKey:["pickup-parcel-workspace",userId,stationId,filter,query,page],queryFn:async()=>{
    const r=await pickupDb.rpc("pickup_parcel_workspace",{_station_id:stationId??null,_status:filter||null,_query:query||null,_offset:page*pageSize});
    if(r.error)throw r.error;
    if(!r.data||typeof r.data.enabled!=="boolean"||!Array.isArray(r.data.parcels))throw Error("Invalid parcel workspace response");
    return r.data as Workspace;
  },refetchInterval:15000,refetchOnWindowFocus:"always"});
  const enabled=q.isSuccess&&q.data.enabled===true;
  const collectionEnabled=enabled&&q.data?.collection_enabled===true;
  useEffect(()=>{if(!collectionEnabled){setCollectionCode("");setCollectionMode(false);}},[collectionEnabled]);
  async function dispatch(p:Parcel){
    if(!seller||!enabled||lock.current||p.status!=="prepared")return;
    if(!window.confirm("Confirm physical dispatch to "+p.station_name+"? Station receipt must be recorded separately."))return;
    lock.current=true;setBusy(true);setError("");setNotice("");
    try{const r=await pickupDb.rpc("pickup_dispatch_parcel",{_parcel_id:p.id});if(r.error)throw r.error;if(r.data!=="dispatched"&&r.data!=="received")throw Error("Dispatch not confirmed");setNotice("Parcel status: "+r.data);await qc.invalidateQueries({queryKey:["pickup-parcel-workspace",userId]});}
    catch(e){setError(pickupError(e));}finally{lock.current=false;setBusy(false);}
  }
  async function receive(e:FormEvent){
    e.preventDefault();const code=barcode.trim();
    if(!stationId||!enabled||lock.current)return;
    if(!validCode(code)){setError("Enter a valid KVP parcel identifier.");return;}
    if(collectionMode){await collect(code);return;}
    if(!window.confirm("Confirm this physical parcel is at "+stationName+"? Receipt is not customer collection."))return;
    lock.current=true;setBusy(true);setError("");setNotice("");
    try{const r=await pickupDb.rpc("pickup_receive_parcel",{_station_id:stationId,_barcode:code});if(r.error)throw r.error;if(r.data?.status!=="received"||r.data?.barcode!==code)throw Error("Receipt not confirmed");setNotice("Receipt recorded: "+code);setBarcode("");await qc.invalidateQueries({queryKey:["pickup-parcel-workspace",userId]});}
    catch(e){setError(pickupError(e));}finally{lock.current=false;setBusy(false);}
  }
  async function collect(barcodeValue:string){
    if(!stationId||!collectionEnabled||lock.current||!/^\d{8}$/.test(collectionCode))return;
    if(!window.confirm("Confirm that the customer has checked this parcel and is ready for physical handover?"))return;
    lock.current=true;setBusy(true);setError("");setNotice("");
    try{
      const r=await pickupDb.rpc("pickup_confirm_collection",{_station_id:stationId,_barcode:barcodeValue,_code:collectionCode});
      if(r.error)throw r.error;
      if(r.data?.ok===true&&r.data?.status==="collected"){setNotice("Verified handover recorded.");setBarcode("");}
      else if(r.data?.reason==="already_collected")setNotice("Collection was previously recorded. Do not hand over another parcel.");
      else if(r.data?.reason==="invalid_code")setError("Incorrect collection code. Attempts remaining: "+String(r.data.attempts_remaining??0));
      else if(r.data?.reason==="code_unavailable")setError("Code expired, locked or unavailable. Ask the customer to request a new code when allowed.");
      else setError("Collection was not confirmed. Check parcel status before handing it over.");
    }catch(e){setError("Collection not confirmed: "+pickupError(e)+" Check status before handing over the parcel.");}
    finally{setCollectionCode("");lock.current=false;setBusy(false);await qc.invalidateQueries({queryKey:["pickup-parcel-workspace",userId]});}
  }
  return <section className="min-w-0 space-y-4">
    <div className={panel}><div className="flex items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><ScanBarcode size={23}/></span><div className="min-w-0"><h2 className="font-display text-lg font-bold">{seller?"Parcel management":"Parcel receipt"}</h2><p className="mt-1 text-sm text-muted-foreground">{seller?"Track assigned parcels, print labels and record dispatch.":"Scan arriving parcels and confirm physical receipt at this station."}</p></div></div>{!enabled&&<div className="mt-4 flex items-start gap-2 rounded-xl bg-muted p-3 text-sm"><AlertCircle size={17} className="mt-0.5 shrink-0"/><span>{q.isPending?"Checking operational availability…":q.isError?"Cannot verify operational availability. Actions are disabled.":"Parcel operations are not enabled yet. Checkout assignment, collection and exception handling are pending."}</span></div>}</div>
    {!seller&&<form className={panel+" space-y-3"} onSubmit={receive}><div className="grid grid-cols-2 gap-2"><Button type="button" variant={collectionMode?"outline":"default"} disabled={busy} onClick={()=>{setCollectionMode(false);setCollectionCode("");setBarcode("");setNotice("");setError("");}}>Receive parcel</Button><Button type="button" variant={collectionMode?"default":"outline"} disabled={!collectionEnabled||busy} onClick={()=>{setCollectionMode(true);setCollectionCode("");setBarcode("");setNotice("");setError("");}}>Customer collection</Button></div><h3 className="font-semibold">{collectionMode?"Verify customer handover":"Receive a parcel"}</h3><label className="block text-xs font-medium text-muted-foreground">Scan or enter parcel code<input className={field+" mt-1 w-full font-mono"} disabled={!enabled||busy} autoComplete="off" value={barcode} maxLength={36} placeholder="KVP-…" onChange={e=>setBarcode(e.target.value)}/></label>{collectionMode&&<label className="block text-xs font-medium text-muted-foreground">Customer collection code<input type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={collectionCode} disabled={busy||!collectionEnabled} onChange={e=>setCollectionCode(e.target.value.replace(/[^0-9]/g,""))} className={field+" mt-1 w-full font-mono"} placeholder="8-digit code"/></label>}<div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={!enabled||busy} onClick={()=>setCamera(true)}><Barcode size={17}/> Camera scanner</Button><Button type="submit" disabled={!enabled||busy||!validCode(barcode.trim())||(collectionMode&&(!collectionEnabled||collectionCode.length!==8))}>{busy?<Loader2 className="animate-spin" size={16}/>:<CheckCircle2 size={16}/>} {collectionMode?"Verify handover":"Confirm receipt"}</Button></div><p className="text-xs text-muted-foreground">Compatible camera or 2D USB scanner. Check the parcel label and condition before confirming.</p></form>}
    {camera&&enabled&&<BarcodeScanner onClose={()=>setCamera(false)} onDetected={code=>{setCamera(false);if(validCode(code.trim())){setBarcode(code.trim());setError("");}else{setBarcode("");setError("That is not a Kivora parcel identifier.");}}}/>}
    {error&&<p role="alert" className="break-words rounded-xl border border-destructive/30 bg-card p-3 text-sm text-destructive">{error}</p>}{notice&&<p role="status" className="break-words rounded-xl bg-muted p-3 text-sm font-semibold">{notice}</p>}
    <form onSubmit={e=>{e.preventDefault();setQuery(input.trim());setPage(0)}} className="flex flex-wrap items-center gap-2"><input aria-label="Search parcels" className={field+" w-full flex-1 min-w-[140px]"} maxLength={40} placeholder={seller?"Parcel code or order number":"Parcel code"} value={input} onChange={e=>setInput(e.target.value)}/><select aria-label="Parcel status" className={field} value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}}><option value="">All statuses</option>{seller&&<option value="prepared">Prepared</option>}<option value="dispatched">Dispatched</option><option value="received">Received</option><option value="collected">Collected</option></select><Button type="submit"><Search size={16}/> Search</Button><Button type="button" variant="outline" size="icon" aria-label="Refresh parcels" onClick={()=>void q.refetch()}><RefreshCw size={16} className={q.isFetching?"animate-spin":""}/></Button></form>
    {q.isPending?<div role="status" className="space-y-3"><span className="sr-only">Loading parcels</span>{[0,1].map(i=><div key={i} className="h-32 animate-pulse rounded-2xl bg-muted"/>)}</div>:q.isError?<div role="alert" className={panel}>Unable to load parcels. <Button variant="outline" onClick={()=>void q.refetch()}>Retry</Button></div>:<>{q.data.parcels.length===0?<div className={panel+" text-center"}><Package className="mx-auto text-muted-foreground" size={32}/><h3 className="mt-2 font-semibold">No parcels found</h3><p className="mt-1 text-sm text-muted-foreground">{seller?"Parcels assigned by future pickup checkout will appear here.":"Dispatched and received parcels for this station appear here."}</p></div>:<div className="grid min-w-0 gap-3 xl:grid-cols-2">{q.data.parcels.map(p=><ParcelCard key={p.id} p={p} seller={seller} enabled={enabled} busy={busy} onDispatch={p=>void dispatch(p)}/>)}</div>}<div className="flex items-center justify-between gap-2"><Button variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-xs">Page {page+1}</span><Button variant="outline" disabled={q.data.parcels.length<pageSize||page*pageSize>=10000} onClick={()=>setPage(p=>p+1)}>Next</Button></div></>}
  </section>;
}
