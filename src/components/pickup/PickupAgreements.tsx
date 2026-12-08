import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Handshake, CheckCircle2, Clock3, ChevronDown, RefreshCw, ArrowRightLeft, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pickupDb, pickupError, feeText } from "./ApprovedStationTools";

export type PickupSide="seller"|"station";
type Partnership={id:string;station_id:string;seller_id:string;status:string;note:string|null;requested_at:string;updated_at:string};
type Decision={decision:string;decided_at:string;decider_side:string};
type Offer={id:string;version_number:number;proposer_side:PickupSide;proposed_by:string;small_parcel_fee:number;medium_parcel_fee:number;large_parcel_fee:number;cod_extra_fee:number|null;return_fee:number|null;note:string|null;created_at:string;pickup_partnership_offer_decisions:Decision|Decision[]|null};
const decision=(o:Offer|undefined)=>Array.isArray(o?.pickup_partnership_offer_decisions)?o.pickup_partnership_offer_decisions[0]:o?.pickup_partnership_offer_decisions;
const fields=[["small_parcel_fee","Small parcel"],["medium_parcel_fee","Medium parcel"],["large_parcel_fee","Large parcel"],["cod_extra_fee","COD extra"],["return_fee","Return handling"]] as const;
const inputClass="mt-1 min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm";
const card="rounded-2xl border border-border bg-card p-4 sm:p-5";
const size=20;
const offerSelect="id,version_number,proposer_side,proposed_by,small_parcel_fee,medium_parcel_fee,large_parcel_fee,cod_extra_fee,return_fee,note,created_at,pickup_partnership_offer_decisions(decision,decided_at,decider_side)";
function money(n:number|null){return n==null?"Not offered":feeText(n);}
function Rates({offer}:{offer:Offer}){
  return <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{fields.map(([k,label])=><div key={k} className="min-w-0 rounded-xl bg-muted/70 px-3 py-2"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 break-words text-sm font-bold tabular-nums">{money(offer[k])}</p></div>)}</div>;
}
function Status({status}:{status:string}){return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${status==="active"?"bg-emerald-500/10 text-emerald-700 dark:text-emerald-300":status==="requested"?"bg-amber-500/10 text-amber-700 dark:text-amber-300":"bg-muted text-muted-foreground"}`}>{status}</span>;}

export function PickupAgreements({userId,side,stationId,stationName,labels={}}:{userId:string;side:PickupSide;stationId?:string;stationName?:string;labels?:Record<string,string>}){
  const [filter,setFilter]=useState("open");const [page,setPage]=useState(0);const [selected,setSelected]=useState<string|null>(null);
  const q=useQuery({queryKey:["pickup-agreements",userId,side,stationId,filter,page],enabled:side==="seller"||!!stationId,queryFn:async()=>{
    let request=pickupDb.from("seller_pickup_partnerships").select("id,station_id,seller_id,status,note,requested_at,updated_at",{count:"exact"});
    request=side==="seller"?request.eq("seller_id",userId):request.eq("station_id",stationId!);
    request=filter==="open"?request.in("status",["requested","active","suspended"]):request.in("status",["rejected","terminated"]);
    const r=await request.order("updated_at",{ascending:false}).order("id").range(page*size,(page+1)*size-1);
    if(r.error)throw r.error;return {rows:(r.data??[]) as Partnership[],count:r.count??0};
  },refetchInterval:20000});
  const ids=q.isSuccess?q.data.rows.map(p=>p.id):[];
  const names=useQuery({queryKey:["pickup-agreement-identities",userId,ids],enabled:ids.length>0,queryFn:async()=>{
    const r=await pickupDb.rpc("pickup_partnership_identities",{_partnership_ids:ids});
    if(r.error)throw r.error;
    return (r.data??[]) as {partnership_id:string;station_name:string;station_code:string;seller_shop_name:string|null}[];
  },refetchInterval:20000});
  function title(p:Partnership){
    const match=names.isSuccess?names.data.find(c=>c.partnership_id===p.id):undefined;
    return side==="seller"?(match?match.station_name+" · "+match.station_code:labels[p.station_id]??"Station "+p.station_id.slice(0,8)):(match?.seller_shop_name??"Seller "+p.seller_id.slice(0,8));
  }
  return <section className="space-y-4">
    <div className={card}><div className="flex items-start gap-3"><div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Handshake size={23}/></div><div><h2 className="font-display text-lg font-bold">Partnership agreements</h2><p className="mt-1 text-sm text-muted-foreground">{stationName?stationName+" · ":""}Agree on handling rates together. Advertised prices and pending offers never change an accepted agreement.</p></div></div><div className="mt-4 flex flex-wrap items-center gap-2">{[["open","Open agreements"],["history","Closed history"]].map(([v,t])=><Button key={v} size="sm" variant={filter===v?"default":"outline"} aria-pressed={filter===v} onClick={()=>{setFilter(v);setPage(0);setSelected(null);}}>{t}</Button>)}<Button className="ml-auto" variant="outline" size="icon" aria-label="Refresh partnerships" onClick={()=>void q.refetch()}><RefreshCw size={16} className={q.isFetching?"animate-spin":""}/></Button></div></div>
    {q.isPending?<div role="status" className="h-28 animate-pulse rounded-2xl bg-muted"><span className="sr-only">Loading partnerships</span></div>:q.isError?<div role="alert" className={card}>Could not load partnerships. <Button variant="outline" onClick={()=>void q.refetch()}>Retry</Button></div>:<>
    {!q.data?.rows.length&&<div className={card+" text-center"}><Handshake className="mx-auto text-muted-foreground" size={32}/><h3 className="mt-3 font-bold">No {filter==="open"?"open agreements":"closed agreements"} yet</h3><p className="mt-1 text-sm text-muted-foreground">{side==="seller"?"Find a station and request a partnership to get started.":"Seller partnership requests will appear here."}</p></div>}
    {names.isError&&<div role="alert" className="text-sm text-muted-foreground">Business labels unavailable. <button className="font-semibold text-primary" onClick={()=>void names.refetch()}>Retry</button></div>}
    {q.data?.rows.map(p=><article key={p.id} className={card+" space-y-3"}><button type="button" className="flex w-full items-center gap-3 text-left" onClick={()=>setSelected(x=>x===p.id?null:p.id)} aria-expanded={selected===p.id}><div className="min-w-0 flex-1"><h3 className="break-words font-bold">{title(p)}</h3><p className="mt-1 text-xs text-muted-foreground">Request {new Date(p.requested_at).toLocaleDateString("en-GH")} · {p.id.slice(0,8)}</p></div><Status status={p.status}/><ChevronDown size={18} className={selected===p.id?"rotate-180":""}/></button>{selected===p.id&&<AgreementDetail key={p.id} p={p} userId={userId} side={side}/>}</article>)}
    <div className="flex items-center justify-between"><Button variant="outline" disabled={!page} onClick={()=>{setPage(p=>p-1);setSelected(null);}}>Previous</Button><span className="text-xs text-muted-foreground">Page {page+1}</span><Button variant="outline" disabled={(page+1)*size>=(q.data?.count??0)} onClick={()=>{setPage(p=>p+1);setSelected(null);}}>Next</Button></div>
    </>}
  </section>;
}
function AgreementDetail({p,userId,side}:{p:Partnership;userId:string;side:PickupSide}){
  const qc=useQueryClient();const [edit,setEdit]=useState<string|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
  const q=useQuery({queryKey:["pickup-agreement-offers",userId,p.id],queryFn:async()=>{
    const r=await pickupDb.from("pickup_partnership_offers").select(offerSelect).eq("partnership_id",p.id).order("version_number",{ascending:false}).limit(15);
    if(r.error)throw r.error;
    // Independently retrieve the latest accepted rate even if there are many later offers.
    const a=await pickupDb.from("pickup_partnership_offers").select(offerSelect.replace("pickup_partnership_offer_decisions(","pickup_partnership_offer_decisions!inner(")).eq("partnership_id",p.id).eq("pickup_partnership_offer_decisions.decision","accepted").order("version_number",{ascending:false}).limit(1);
    if(a.error)throw a.error;
    return {history:(r.data??[]) as unknown as Offer[],accepted:(a.data?.[0]??null) as unknown as Offer|null};
  },refetchInterval:15000});
  const latest=q.data?.history[0];const accepted=q.data?.accepted;const pending=!!latest&&!decision(latest);const canPrice=p.status==="requested"||p.status==="active";
  const mayRespond=canPrice&&pending&&latest?.proposer_side!==side&&latest?.proposed_by!==userId;
  async function mutate(rpc:string,args:Record<string,unknown>,success:string){
    if(busy)return;setBusy(true);setError("");setNotice("");
    try{const r=await pickupDb.rpc(rpc,args);if(r.error)throw r.error;
      setEdit(null);setNotice(success);
      await Promise.all([qc.invalidateQueries({queryKey:["pickup-agreement-offers",userId,p.id]}),qc.invalidateQueries({queryKey:["pickup-agreements",userId]}),qc.invalidateQueries({queryKey:["pickup-seller-partnerships",userId]})]);
    }catch(e){setError(pickupError(e));void q.refetch();}finally{setBusy(false);}
  }
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!latest||busy||edit!==latest.id)return;const f=new FormData(e.currentTarget);const value=(k:string)=>String(f.get(k)??"").trim()===""?null:Number(f.get(k));
    void mutate("pickup_propose_partnership_rates",{_partnership_id:p.id,_expected_offer_id:latest.id,_small_fee:value("small_parcel_fee"),_medium_fee:value("medium_parcel_fee"),_large_fee:value("large_parcel_fee"),_cod_extra_fee:value("cod_extra_fee"),_return_fee:value("return_fee"),_note:String(f.get("note")??"").trim()||null},"Offer sent. The other party must accept the new rates.");
  }
  if(q.isPending)return <p role="status" className="text-sm text-muted-foreground">Loading rate history…</p>;
  if(q.isError)return <div role="alert" className="text-sm">Could not load agreement prices. <Button variant="outline" onClick={()=>void q.refetch()}>Retry</Button></div>;
  return <div className="space-y-4 border-t border-border pt-4">
    {accepted?<section className="space-y-2 rounded-2xl border border-emerald-500/30 p-3"><h4 className="flex items-center gap-2 font-semibold"><ShieldCheck size={19} className="text-emerald-600"/> {p.status==="active"?"Agreed handling rates":"Last agreed handling rates"} · v{accepted.version_number}</h4><Rates offer={accepted}/><p className="text-xs text-muted-foreground">Accepted {decision(accepted)?.decided_at?new Date(decision(accepted)!.decided_at).toLocaleString("en-GH"):"Previously"}. {p.status!=="active"?"Not currently active.":"Pending revisions do not replace these rates."}</p></section>:<div className="rounded-xl bg-muted p-3 text-sm">No mutually accepted rates yet.</div>}
    {latest&&<section className="space-y-2"><h4 className="flex items-center gap-2 font-semibold"><ArrowRightLeft size={18} className="text-primary"/> Latest offer · v{latest.version_number}</h4><p className="text-xs text-muted-foreground">Proposed by {latest.proposer_side===side?"your side":"the other party"} · {decision(latest)?.decision??"Awaiting response"}</p><Rates offer={latest}/>{latest.note&&<p className="whitespace-pre-wrap break-words text-sm">{latest.note}</p>}
      {mayRespond&&<div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={()=>{if(window.confirm("Accept these exact handling rates?"))void mutate("pickup_respond_to_offer",{_offer_id:latest.id,_decision:"accepted"},"Offer accepted.");}}><CheckCircle2 size={16}/> Accept rates</Button><Button variant="outline" disabled={busy} onClick={()=>{if(window.confirm("Decline this offer?"))void mutate("pickup_respond_to_offer",{_offer_id:latest.id,_decision:"declined"},"Offer declined.");}}>Decline</Button></div>}
      {canPrice&&<Button variant="outline" disabled={busy} onClick={()=>setEdit(x=>x===latest.id?null:latest.id)}>{edit===latest.id?"Cancel revision":pending?"Propose counteroffer":"Propose new rates"}</Button>}
      {canPrice&&edit&&edit!==latest.id&&<p role="status" className="text-sm text-muted-foreground">The latest offer changed. Review it and start a new counteroffer.</p>}
      {canPrice&&edit===latest.id&&<form className="space-y-3 rounded-xl border border-border p-3" onSubmit={submit} key={latest.id}><fieldset disabled={busy} className="grid grid-cols-2 gap-3">{fields.map(([k,label])=><label key={k} className="text-sm font-medium">{label} (GHS)<input name={k} type="number" required={!["cod_extra_fee","return_fee"].includes(k)} min={0} max={1000} step="0.01" defaultValue={latest[k]??""} className={inputClass}/></label>)}<label className="col-span-2 text-sm font-medium">Message with offer<textarea name="note" maxLength={500} className={inputClass}/></label></fieldset><Button type="submit" disabled={busy}>Send offer</Button><p className="text-xs text-muted-foreground">Optional blank rates mean the service is not offered. The administrator's fee limit is enforced by the database.</p></form>}
    </section>}
    <details className="rounded-xl border border-border p-3"><summary className="cursor-pointer text-sm font-semibold">Recent rate history (up to 15 versions)</summary><div className="mt-3 space-y-2">{q.data?.history.map(o=><div key={o.id} className="rounded-xl bg-muted/60 p-3"><p className="flex items-center gap-2 text-sm font-semibold"><Clock3 size={15}/> v{o.version_number} · {decision(o)?.decision??(o.id===latest?.id?"Awaiting response":"Superseded")}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(o.created_at).toLocaleString("en-GH")} · {o.proposer_side}</p><div className="mt-2"><Rates offer={o}/></div></div>)}</div></details>
    <div className="flex flex-wrap gap-2">{(side==="station"?(p.status==="requested"?["reject"]:p.status==="active"?["suspend","terminate"]:p.status==="suspended"?["resume","terminate"]:[]):["requested","active","suspended"].includes(p.status)?["terminate"]:[]).map(action=><Button key={action} variant="outline" disabled={busy} className="capitalize" onClick={()=>{if(window.confirm(action+" this partnership?"))void mutate("pickup_decide_partnership",{_id:p.id,_action:action,_note:null},"Partnership updated.");}}>{action==="terminate"?"End partnership":action}</Button>)}</div>
    {error&&<p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}{notice&&<p role="status" className="rounded-xl bg-muted p-3 text-sm">{notice}</p>}
  </div>;
}
