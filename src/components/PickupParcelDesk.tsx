import {useState,useRef} from "react";
import {useQuery} from "@tanstack/react-query";
import {PackageCheck,ScanBarcode,Printer,RefreshCw} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {BarcodeScanner} from "@/components/pos/BarcodeScanner";
import {code128Svg} from "@/lib/barcode128";
type Parcel={id:string;barcode:string;status:string;parcel_size:string;created_at:string;received_at:string|null;order_number?:string;station_name?:string;station_code?:string;station_address?:string;station_town?:string;station_region?:string;handling_fee?:number};
type Workspace={enabled:boolean;collection_enabled:boolean;parcels:Parcel[]};
const validBarcode=(s:string)=>/^KVP-[a-f0-9]{32}$/.test(s);
async function rpc(name:string,args:Record<string,unknown>){const {data,error}=await(supabase as any).rpc(name,args);if(error)throw error;return data;}
function printLabel(p:Parcel){
 if(!validBarcode(p.barcode))return;
 const w=window.open("","_blank","width=750,height=480");
 if(!w){alert("Allow pop-ups to print the parcel label.");return;}
 w.opener=null;
 const doc=w.document;doc.title="Kivora parcel label";
 const main=doc.createElement("main");main.style.cssText="font-family:Arial,sans-serif;padding:16px;max-width:180mm";
 const h=doc.createElement("h2");h.textContent="KIVORA PICKUP";main.append(h);
 for(const text of [p.order_number?"Order: "+p.order_number:"",p.station_name?"Station: "+p.station_name+" · "+(p.station_code??""):"",p.station_address??"",p.station_town&&p.station_region?p.station_town+", "+p.station_region:""]){if(!text)continue;const el=doc.createElement("p");el.textContent=text;main.append(el);}
 const barcode=doc.createElement("div");barcode.style.cssText="width:165mm;max-width:100%;background:white";barcode.innerHTML=code128Svg(p.barcode,80,2);main.append(barcode);
 const code=doc.createElement("p");code.style.cssText="font:14px monospace;overflow-wrap:anywhere";code.textContent=p.barcode;main.append(code);
 doc.body.append(main);const button=doc.createElement("button");button.textContent="Print label";button.onclick=()=>w.print();doc.body.append(button);
 const style=doc.createElement("style");style.textContent="@media print{button{display:none}body{margin:0}}";doc.head.append(style);
}
export function PickupParcelDesk({userId,stationId}:{userId:string;stationId?:string}){
 const seller=!stationId;
 const [open,setOpen]=useState(false),[status,setStatus]=useState(""),[search,setSearch]=useState(""),[submitted,setSubmitted]=useState(""),[page,setPage]=useState(0);
 const [code,setCode]=useState(""),[scanner,setScanner]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[blocked,setBlocked]=useState(false);
 const lock=useRef(false);
 const q=useQuery({queryKey:["pickup-parcel-desk",userId,stationId??"seller",status,submitted,page],enabled:open,retry:false,refetchInterval:30000,queryFn:async()=>{
 const data=await rpc("pickup_parcel_workspace",{_station_id:stationId??null,_status:status||null,_query:submitted||null,_offset:page*25});
 if(typeof data?.enabled!=="boolean"||!Array.isArray(data?.parcels))throw Error("Invalid parcel workspace");return data as Workspace;
 }});
 const ready=q.isSuccess&&q.data.enabled===true&&!q.isFetching&&!busy&&!blocked;
 async function action(p:Parcel){
 if(!ready||lock.current||!validBarcode(p.barcode)||(seller?p.status!=="prepared":p.status!=="dispatched"))return;
 if(!confirm(seller?"Confirm this parcel has physically left your shop?":"Confirm this parcel is physically present at your station?"))return;
 lock.current=true;setBusy(true);setMessage("");
 try{const r=await rpc(seller?"pickup_dispatch_parcel":"pickup_receive_parcel",seller?{_parcel_id:p.id}:{_station_id:stationId,_barcode:p.barcode});
 if(seller?r!=="dispatched"&&r!=="received":r?.status!=="received")throw Error("Parcel update could not be confirmed.");
 setMessage(seller?"Dispatch recorded.":"Parcel receipt recorded.");
 const result=await q.refetch();if(!result.isSuccess)setBlocked(true);if(!seller)setCode("");
 }catch(e:any){setMessage(e?.message??"Could not confirm parcel update. Refresh before retrying.");setBlocked(true);}
 finally{lock.current=false;setBusy(false);}
 }
 function lookup(value:string){const v=value.trim();setCode(v);if(!validBarcode(v)){setMessage("Enter a valid Kivora parcel barcode starting with KVP-.");return;}setMessage("");setStatus("");setPage(0);setSubmitted(v);setBlocked(false);}
 const refresh=async()=>{const r=await q.refetch();if(r.isSuccess)setBlocked(false);};
 return <section className="space-y-3 rounded-xl border border-border bg-card p-3"><div className="flex flex-wrap items-center gap-2"><PackageCheck size={20} className="text-primary"/><h2 className="flex-1 text-sm font-bold">{seller?"Pickup parcel dispatch":"Parcel receiving desk"}</h2><Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>setOpen(v=>!v)}>{open?"Close":"Open desk"}</Button></div>
 {open&&<>{q.isPending?<p role="status" className="text-xs">Loading parcel records…</p>:q.isError?<p role="alert" className="text-xs text-destructive">Parcel records unavailable. Actions are blocked.</p>:!q.data?.enabled?<p role="status" className="rounded-lg bg-muted p-3 text-xs">Parcel operations are not enabled yet. Existing records are read-only.</p>:null}
 {!seller&&<><form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();lookup(code);}}><Input value={code} onChange={e=>setCode(e.target.value)} maxLength={40} autoComplete="off" placeholder="Scan or enter KVP- barcode" aria-label="Parcel barcode" disabled={busy}/><Button type="submit" disabled={busy||!validBarcode(code.trim())}>Find parcel</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>setScanner(true)}><ScanBarcode size={16}/>Camera</Button></form><p className="text-xs text-muted-foreground">USB scanners can type directly into the barcode field. Scanning only locates a parcel; confirm receipt separately.</p></>}
 {seller&&<form className="flex gap-2" onSubmit={e=>{e.preventDefault();setPage(0);setSubmitted(search.trim());}}><Input value={search} maxLength={40} onChange={e=>setSearch(e.target.value)} placeholder="Search order or barcode" aria-label="Search parcels"/><Button type="submit" variant="outline" disabled={busy}>Search</Button></form>}
 <div className="flex flex-wrap items-center gap-2"><select aria-label="Parcel status filter" value={status} disabled={busy} onChange={e=>{setStatus(e.target.value);setPage(0);setSubmitted("");setCode("");setSearch("");}} className="min-h-10 rounded border border-border bg-background p-2 text-xs"><option value="">All statuses</option>{(seller?["prepared","dispatched","received","collected"]:["dispatched","received","collected"]).map(s=><option key={s} value={s}>{s}</option>)}</select><Button size="sm" variant="outline" disabled={busy||q.isFetching} onClick={refresh}><RefreshCw size={14}/>Refresh</Button>{submitted&&<Button size="sm" variant="ghost" disabled={busy} onClick={()=>{setSubmitted("");setCode("");setSearch("");setPage(0);}}>Clear search</Button>}</div>
 {message&&<p role="status" className="rounded-lg bg-muted p-2 text-sm">{message}</p>}
 {q.isSuccess&&<>{!q.data.parcels.length&&<p className="text-xs text-muted-foreground">No matching parcels.</p>}{q.data.parcels.map(p=><article key={p.id} className="space-y-2 rounded-lg border border-border p-3"><div className="flex justify-between gap-2"><strong className="text-sm">{seller?p.order_number??"Parcel":"Parcel"}</strong><span className="text-xs capitalize">{p.status}</span></div><p className="break-all font-mono text-xs">{p.barcode}</p><p className="text-xs capitalize">{p.parcel_size} parcel</p>{seller&&<><p className="text-xs">{p.station_name} · {p.station_code}</p><p className="text-xs">{p.station_address}, {p.station_town}, {p.station_region}</p>{p.handling_fee!=null&&<p className="text-xs">Station handling: GH₵ {Number(p.handling_fee).toFixed(2)}</p>}<Button size="sm" variant="outline" disabled={!validBarcode(p.barcode)} onClick={()=>printLabel(p)}><Printer size={15}/>Print label</Button></>}{(seller?p.status==="prepared":p.status==="dispatched")&&<Button size="sm" disabled={!ready} onClick={()=>action(p)}>{busy?"Recording…":seller?"Confirm dispatch":"Confirm receipt"}</Button>}{p.status==="received"&&<p className="text-xs text-muted-foreground">Received. Customer collection verification is a separate step.</p>}</article>)}<div className="flex justify-between"><Button size="sm" variant="outline" disabled={page===0||busy||q.isFetching} onClick={()=>setPage(p=>p-1)}>Previous</Button><Button size="sm" variant="outline" disabled={q.data.parcels.length<25||page>=400||busy||q.isFetching} onClick={()=>setPage(p=>p+1)}>Next</Button></div></>}
 {scanner&&<BarcodeScanner onClose={()=>setScanner(false)} onDetected={v=>{setScanner(false);lookup(v);}}/>}
 </>}
 </section>;
}
