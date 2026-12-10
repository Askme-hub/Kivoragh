import {useState,useRef} from "react";
import {useQuery} from "@tanstack/react-query";
import {Handshake,RefreshCw} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
type Side="seller"|"station";
type Partnership={id:string;status:string;requested_at:string;station_name?:string;seller_shop_name?:string};
type Offer={id:string;version_number:number;proposer_side:Side;small_parcel_fee:number;medium_parcel_fee:number;large_parcel_fee:number;cod_extra_fee:number|null;return_fee:number|null;note:string|null;decision?:"accepted"|"declined"};
const fields=[["small_parcel_fee","Small parcel"],["medium_parcel_fee","Medium parcel"],["large_parcel_fee","Large parcel"],["cod_extra_fee","COD service"],["return_fee","Return drop-off"]] as const;
const money=(v:number|null)=>v==null?"Not offered":"GH₵ "+Number(v).toFixed(2);
async function rpc(name:string,args:Record<string,unknown>){const {data,error}=await(supabase as any).rpc(name,args);if(error)throw error;return data;}
function Rates({offer}:{offer:Offer}){return <dl className="space-y-2 rounded-xl bg-muted/40 p-3 text-sm">{fields.map(([k,label])=><div key={k} className="flex justify-between gap-2"><dt>{label}</dt><dd className="font-semibold">{money(offer[k])}</dd></div>)}</dl>}
function Negotiation({p,offer,accepted,side,onChanged}:{p:Partnership;offer:Offer;accepted:Offer|null;side:Side;onChanged:()=>Promise<unknown>}){
 const [edit,setEdit]=useState(false),[note,setNote]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false),[stale,setStale]=useState(false);
 const [fees,setFees]=useState(()=>fields.map(([k])=>offer[k]==null?"":String(offer[k])));
 const lock=useRef(false);
 const eligible=["requested","active"].includes(p.status);
 const canRespond=eligible&&!offer.decision&&offer.proposer_side!==side;
 const valid=fees.every((v,i)=>(i>=3&&v==="")||(/^\d+(\.\d{1,2})?$/.test(v)&&Number(v)<=1000));
 async function act(action:"accepted"|"declined"|"propose"){
  if(lock.current||stale||!eligible||(action==="propose"?!valid:!canRespond))return;
  if(!confirm(action==="propose"?"Send these proposed rates for the other party to review?":action==="accepted"?"Accept these exact rates as the partnership agreement?":"Decline this offer? Existing accepted rates will remain unchanged."))return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   if(action==="propose")await rpc("pickup_propose_partnership_rates",{_partnership_id:p.id,_expected_offer_id:offer.id,_small_fee:Number(fees[0]),_medium_fee:Number(fees[1]),_large_fee:Number(fees[2]),_cod_extra_fee:fees[3]===""?null:Number(fees[3]),_return_fee:fees[4]===""?null:Number(fees[4]),_note:note.trim()||null});
   else await rpc("pickup_respond_to_offer",{_offer_id:offer.id,_decision:action});
   setStale(true);setMessage("Decision saved. Refreshing agreement…");await onChanged();
  }catch(e:any){setMessage(e?.message||"Unable to confirm update. Refresh before retrying.");setStale(true);}
  finally{lock.current=false;setBusy(false);}
 }
 return <div className="space-y-3">
 <div className="flex justify-between gap-2"><span className="text-xs font-semibold">Latest offer · v{offer.version_number}</span><span className="text-xs capitalize">{offer.decision??(offer.proposer_side===side?"Awaiting other party":"Awaiting your response")}</span></div>
 <Rates offer={offer}/>{offer.note&&<p className="break-words text-xs">Offer note: {offer.note}</p>}
 {accepted&&accepted.id!==offer.id&&<div className="space-y-1"><p className="text-sm font-semibold text-primary">Last accepted agreement · v{accepted.version_number}</p><Rates offer={accepted}/></div>}
 {eligible&&<><div className="flex flex-wrap gap-2">{canRespond&&<><Button size="sm" disabled={busy||stale} onClick={()=>act("accepted")}>Accept rates</Button><Button size="sm" variant="outline" disabled={busy||stale} onClick={()=>act("declined")}>Decline offer</Button></>}<Button size="sm" variant="outline" disabled={busy||stale} onClick={()=>setEdit(v=>!v)}>{edit?"Cancel proposal":"Propose new rates"}</Button></div>
 {edit&&<div className="space-y-3 rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">The other party must accept the new rates. Administrator limits and registered services are checked by the server.</p><div className="grid gap-3 sm:grid-cols-2">{fields.map(([k,label],i)=><label key={k} className="text-xs font-medium">{label} (GH₵)<Input className="min-h-11" inputMode="decimal" value={fees[i]} disabled={busy||stale} onChange={e=>setFees(f=>f.map((v,j)=>j===i?e.target.value:v))}/></label>)}</div><label className="block text-xs">Optional note<textarea value={note} maxLength={500} disabled={busy||stale} onChange={e=>setNote(e.target.value)} className="mt-1 w-full rounded border border-border bg-background p-2 text-sm"/></label><Button disabled={!valid||busy||stale} onClick={()=>act("propose")}>Send proposed rates</Button></div>}</>}
 {message&&<p role="status" className="text-xs">{message}</p>}
 </div>;
}
export function PickupAgreement({partnership,userId,side,onChanged}:{partnership:Partnership;userId:string;side:Side;onChanged:()=>Promise<unknown>}){
 const [open,setOpen]=useState(false),[revision,setRevision]=useState(0);
 const q=useQuery({queryKey:["pickup-agreement",userId,side,partnership.id],enabled:open,retry:false,queryFn:async()=>{
  const {data,error}=await(supabase as any).from("pickup_partnership_offers").select("id,version_number,proposer_side,small_parcel_fee,medium_parcel_fee,large_parcel_fee,cod_extra_fee,return_fee,note").eq("partnership_id",partnership.id).order("version_number",{ascending:false});
  if(error)throw error;const offers=(data??[]) as Offer[];if(!offers.length)return {offer:null,accepted:null};
  // Fetch decisions in bounded chunks; fail closed on read errors.
  const decisions=new Map<string,"accepted"|"declined">();
  for(let i=0;i<offers.length;i+=100){const r=await(supabase as any).from("pickup_partnership_offer_decisions").select("offer_id,decision").in("offer_id",offers.slice(i,i+100).map(o=>o.id));if(r.error)throw r.error;for(const d of r.data??[])decisions.set(d.offer_id,d.decision);}
  const rows=offers.map(o=>({...o,decision:decisions.get(o.id)}));return {offer:rows[0],accepted:rows.find(o=>o.decision==="accepted")??null};
 }});
 const refresh=async()=>{await onChanged();const r=await q.refetch();if(r.isSuccess)setRevision(v=>v+1);};
 return <div className="space-y-2"><Button type="button" variant="outline" size="sm" onClick={()=>setOpen(v=>!v)}>{open?"Close agreement":"View pricing agreement"}</Button>{open&&(q.isPending?<p className="text-xs">Loading agreement…</p>:q.isError?<><p role="alert" className="text-xs text-destructive">Unable to verify agreement rates or decisions. Actions unavailable.</p><Button size="sm" variant="outline" onClick={refresh}>Retry</Button></>:q.data?.offer?<><Button size="sm" variant="ghost" disabled={q.isFetching} onClick={refresh}><RefreshCw size={14}/>Refresh agreement</Button><Negotiation key={q.data.offer.id+":"+q.data.offer.decision+":"+revision} p={partnership} offer={q.data.offer} accepted={q.data.accepted} side={side} onChanged={refresh}/></>:<p className="text-xs text-muted-foreground">No priced offer available.</p>)}</div>;
}
export function PickupIncomingPartnerships({stationId,userId,initiallyOpen=false}:{stationId:string;userId:string;initiallyOpen?:boolean}){
 const [open,setOpen]=useState(initiallyOpen),[page,setPage]=useState(0),[filter,setFilter]=useState("all");
 const q=useQuery({queryKey:["pickup-incoming",userId,stationId,filter,page],enabled:open,retry:false,refetchInterval:60000,queryFn:async()=>{
 let query=(supabase as any).from("seller_pickup_partnerships").select("id,status,requested_at").eq("station_id",stationId);if(filter!=="all")query=query.eq("status",filter);
 const {data,error}=await query.order("requested_at",{ascending:false}).order("id",{ascending:false}).range(page*25,page*25+24);
 if(error)throw error;const rows=(data??[]) as Partnership[];if(!rows.length)return rows;
 const ids=await rpc("pickup_partnership_identities",{_partnership_ids:rows.map(p=>p.id)});
 return rows.map(p=>({...p,...(ids??[]).find((i:{partnership_id:string})=>i.partnership_id===p.id)})) as Partnership[];
 }});
 return <div className="space-y-3"><Button type="button" variant="outline" onClick={()=>setOpen(v=>!v)}><Handshake size={16}/>{open?"Close partnerships":"Manage seller partnerships"}</Button>{open&&<><div className="flex justify-between gap-2"><h3 className="font-bold text-lg">Seller partnerships</h3><Button size="sm" variant="ghost" disabled={q.isFetching} onClick={()=>q.refetch()}>Refresh</Button></div><div className="flex flex-wrap gap-2">{[{id:"all",label:"All"},{id:"requested",label:"Requests"},{id:"active",label:"Active"}].map(t=><Button key={t.id} type="button" variant={filter===t.id?"default":"outline"} aria-pressed={filter===t.id} className="min-h-11" onClick={()=>{setFilter(t.id);setPage(0);}}>{t.label}</Button>)}</div>{q.isPending?<p className="text-xs">Loading requests…</p>:q.isError?<p role="alert" className="text-xs text-destructive">Unable to load partnerships. Refresh to retry.</p>:<>{!q.data?.length&&<p className="text-xs text-muted-foreground">No partnership requests on this page.</p>}{q.data?.map(p=><article key={p.id} className="space-y-2 rounded-lg border border-border p-3"><div className="flex justify-between gap-2"><strong className="text-sm break-words">{p.seller_shop_name||"Seller"}</strong><span className="rounded-md bg-muted px-2 py-1 text-xs capitalize">{p.status}</span></div><PickupAgreement partnership={p} userId={userId} side="station" onChanged={()=>q.refetch()}/></article>)}<div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted-foreground">Page {page+1} · up to 25 agreements</span><Button size="sm" variant="outline" disabled={page===0||q.isFetching} onClick={()=>setPage(p=>p-1)}>Previous</Button><Button size="sm" variant="outline" disabled={(q.data?.length??0)<25||q.isFetching} onClick={()=>setPage(p=>p+1)}>Next</Button></div></>}</>}</div>;
}
