import {useRef,useState,type FormEvent} from "react";
import {useQuery} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {pickupDb,pickupError,feeText} from "./ApprovedStationTools";

type Row={order_id:string;order_number:string;station_name:string;quoted_amount:number;actual_amount:number|null;carrier_name:string;booking_reference:string;receipt_reference:string|null;evidence_note:string|null;network:string|null;account_name:string|null;account_number:string|null;status:string;eligible:boolean;variance:boolean;can_claim:boolean;payout_reference:string|null};
const field="mt-1 min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm";
const labels:Record<string,string>={unclaimed:"Awaiting claim",no_fee:"No reimbursement",pending:"Under review",approved:"Approved",processing:"Transfer authorized",paid:"Reimbursed",rejected:"Rejected"};
export function PickupTransportSettlement({userId,stationId,admin=false}:{userId:string;stationId?:string;admin?:boolean}){
 const [page,setPage]=useState(0);const [selected,setSelected]=useState<{id:string;action:string}|null>(null);
 const [amount,setAmount]=useState("");const [receipt,setReceipt]=useState("");const [note,setNote]=useState("");const [network,setNetwork]=useState("MTN");const [name,setName]=useState("");const [phone,setPhone]=useState("");const [reference,setReference]=useState("");
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [message,setMessage]=useState("");const lock=useRef(false);
 const q=useQuery({queryKey:["pickup-transport-settlement",userId,stationId??null,admin,page],queryFn:async()=>{
  const r=await pickupDb.rpc("pickup_transport_settlement_workspace",{_station_id:stationId??null,_offset:page*25});
  if(r.error)throw r.error;if(!Array.isArray(r.data?.orders)||typeof r.data.enabled!=="boolean")throw Error("Invalid transport workspace");
  return r.data as {enabled:boolean;orders:Row[]};
 },refetchInterval:20000,refetchOnWindowFocus:"always",retry:false});
 function choose(row:Row,action:string){setSelected({id:row.order_id,action});setAmount(String(row.quoted_amount));setReceipt("");setNote("");setName("");setPhone("");setReference("");setError("");setMessage("");}
 async function submit(e:FormEvent){
  e.preventDefault();if(!selected||lock.current||!q.isSuccess)return;
  const row=q.data.orders.find(r=>r.order_id===selected.id);if(!row)return;
  const action=selected.action;const n=Number(amount);
  if(action==="claim"){
   if(admin||!row.can_claim||amount.trim()===""||!Number.isFinite(n)||n<0||n>10000||Math.abs(n*100-Math.round(n*100))>0.000001||receipt.trim().length<3||note.trim().length<5||name.trim().length<2||phone.trim().length<10)return;
   if(!window.confirm("Submit the actual carrier cost and payment evidence? Details cannot be changed after submission. Any difference from the quotation requires separate reconciliation."))return;
  }else{
   if(!admin||note.trim().length<5||(action==="paid"&&reference.trim().length<5))return;
   if(!window.confirm(action==="processing"?"Authorize one manual reimbursement only after verifying the original carrier payment and destination. Do not repeat an uncertain transfer.":action==="paid"?"Record only an independently verified completed external payout.":"Confirm this transport claim decision?"))return;
  }
  lock.current=true;setBusy(true);setError("");setMessage("");
  try{
   const r=action==="claim"?await pickupDb.rpc("pickup_submit_transport_claim",{_order_id:row.order_id,_actual_amount:n,_receipt_reference:receipt.trim(),_evidence_note:note.trim(),_network:network,_account_name:name.trim(),_account_number:phone.trim()}):
    await pickupDb.rpc("pickup_admin_decide_transport_claim",{_order_id:row.order_id,_decision:action,_note:note.trim(),_reference:action==="paid"?reference.trim():null});
   if(r.error)throw r.error;
   if(r.data==="processing")setMessage("Fresh manual reimbursement authorization recorded. Verify the recipient and send once externally. If uncertain, reconcile; do not send again.");
   else if(r.data==="already_processing")setMessage("An authorization already exists. Do not transfer again.");
   else if(["submitted","already_submitted",action,"already_"+action].includes(String(r.data)))setMessage("Record saved. Kivora did not send an external payout.");
   else throw Error("Result not confirmed");
   setSelected(null);setPhone("");setName("");setReference("");setReceipt("");setNote("");
  }catch(e){setError(pickupError(e)+". Check the refreshed claim status before taking external action.");}
  finally{await q.refetch().catch(()=>undefined);setBusy(false);lock.current=false;}
 }
 if(q.isPending)return <div className="h-32 animate-pulse rounded-xl bg-muted" role="status" aria-label="Loading transport reconciliation"/>;
 if(q.isError)return <div role="alert" className="rounded-xl border border-border p-3 text-sm">Transport records unavailable. <Button variant="outline" onClick={()=>void q.refetch()}>Retry</Button></div>;
 return <section className="min-w-0 space-y-3"><h3 className="font-display text-lg font-bold">Transport cost reconciliation</h3>
 <p className="text-sm text-muted-foreground">Separate seller reimbursement for actual carrier payments. No markup or commission on this fee. Exact-cost claims require independent receipt verification, completed collection, a 48-hour hold and no open dispute. Cost differences need separate review.</p>
 {!q.data.enabled&&<p className="rounded-xl bg-muted p-3 text-sm">New transport claims and transfer authorizations are disabled.</p>}
 {q.data.orders.length===0?<p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">No completed pickup orders for transport reconciliation.</p>:q.data.orders.map(row=><article key={row.order_id} className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4">
 <div className="flex flex-wrap justify-between gap-2"><div><p className="font-bold">{row.order_number}</p><p className="text-xs text-muted-foreground">{row.station_name}</p></div><span className="text-xs font-semibold">{labels[row.status]??"Review"}</span></div>
 <div className="grid gap-2 sm:grid-cols-2"><p className="text-sm">Quoted cost <strong>{feeText(row.quoted_amount)}</strong></p><p className="text-sm">Actual cost <strong>{row.actual_amount===null?"Not submitted":feeText(row.actual_amount)}</strong></p></div>
 <p className="break-words text-xs text-muted-foreground">{row.carrier_name} · Booking {row.booking_reference}</p>
 {row.receipt_reference&&<p className="break-words text-sm">Receipt: {row.receipt_reference}</p>}{row.evidence_note&&<p className="break-words text-sm">{row.evidence_note}</p>}
 {row.account_number&&<p className="break-words text-sm">{row.network} · {row.account_name} · {row.account_number}</p>}
 {row.variance&&<p role="alert" className="rounded-lg bg-muted p-2 text-sm">Cost discrepancy — no automatic reimbursement or customer charge. Contact support for reconciliation.</p>}
 {row.payout_reference&&<p className="break-all text-xs">External payout reference: {row.payout_reference}</p>}
 {row.status==="processing"&&<p className="text-xs text-muted-foreground">Transfer authorization exists. Reconcile the existing attempt; never send again.</p>}
 {!selected&&<div className="flex flex-wrap gap-2">{!admin&&row.can_claim&&<Button type="button" onClick={()=>choose(row,"claim")}>Submit carrier cost</Button>}{admin&&(row.status==="pending"?[...(q.data.enabled&&row.eligible&&!row.variance?["approved"]:[]),"rejected"]:row.status==="approved"?[...(q.data.enabled&&row.eligible&&!row.variance?["processing"]:[]),"rejected"]:row.status==="processing"?["paid"]:[]).map(action=><Button type="button" variant="outline" key={action} onClick={()=>choose(row,action)}>{({approved:"Approve verified receipt",processing:"Authorize reimbursement",rejected:"Reject before transfer",paid:"Record verified payout"} as Record<string,string>)[action]}</Button>)}</div>}
 {selected?.id===row.order_id&&<form onSubmit={submit} className="space-y-3 rounded-xl bg-muted/50 p-3"><fieldset disabled={busy} className="space-y-2">
 {selected.action==="claim"&&<><label className="block text-xs font-semibold">Actual amount paid (GH₵)<input type="number" min="0" max="10000" step="0.01" required className={field} value={amount} onChange={e=>setAmount(e.target.value)}/></label><label className="block text-xs font-semibold">Carrier receipt reference<input required minLength={3} maxLength={100} className={field} value={receipt} onChange={e=>setReceipt(e.target.value)}/></label><label className="block text-xs font-semibold">Reimbursement network<select className={field} value={network} onChange={e=>setNetwork(e.target.value)}><option value="MTN">MTN MoMo</option><option value="TELECEL">Telecel Cash</option><option value="AT">AT Money</option></select></label><label className="block text-xs font-semibold">Registered account name<input className={field} required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label><label className="block text-xs font-semibold">Mobile Money number<input className={field} required type="tel" maxLength={20} value={phone} onChange={e=>setPhone(e.target.value)}/></label></>}
 <label className="block text-xs font-semibold">{selected.action==="claim"?"Receipt evidence and payment details":"Independent verification / audit note"}<textarea className={field} required minLength={5} maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
 {selected.action==="paid"&&<label className="block text-xs font-semibold">Verified external payout reference<input className={field} required minLength={5} maxLength={100} value={reference} onChange={e=>setReference(e.target.value)}/></label>}
 <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{busy?"Saving…":"Confirm"}</Button><Button variant="outline" type="button" onClick={()=>setSelected(null)}>Cancel</Button></div></fieldset></form>}
 </article>)}
 <div className="flex justify-between gap-2"><Button variant="outline" disabled={page===0||busy||!!selected} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-xs">Page {page+1}</span><Button variant="outline" disabled={q.data.orders.length<25||page*25>=10000||busy||!!selected} onClick={()=>setPage(p=>p+1)}>Next</Button></div>
 {message&&<p role="status" className="rounded-xl bg-muted p-3 text-sm">{message}</p>}{error&&<p role="alert" className="break-words text-sm text-destructive">{error}</p>}
 </section>;
}
