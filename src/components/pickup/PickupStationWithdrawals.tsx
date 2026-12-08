import { useRef,useState,type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { pickupDb,feeText,pickupError } from "./ApprovedStationTools";

type Withdrawal={id:string;amount:number;network:string;account_name:string;account_number:string;status:"pending"|"approved"|"processing"|"paid"|"rejected";created_at:string;payout_reference:string|null};
type Workspace={enabled:boolean;can_request:boolean;available_balance:number;reserved_balance:number;paid_total:number;dispute_hold:boolean;count:number;withdrawals:Withdrawal[]};
const field="mt-1 min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm";
export function PickupStationWithdrawals({stationId,userId,admin}:{stationId:string;userId:string;admin:boolean}){
 const [page,setPage]=useState(0);const [amount,setAmount]=useState("");const [network,setNetwork]=useState("MTN");const [name,setName]=useState("");const [number,setNumber]=useState("");
 const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");const [error,setError]=useState("");const [uncertain,setUncertain]=useState(false);
 const [action,setAction]=useState<{row:Withdrawal;decision:string}|null>(null);const [note,setNote]=useState("");const [reference,setReference]=useState("");
 const request=useRef<string|null>(null);const lock=useRef(false);
 const q=useQuery({queryKey:["pickup-station-withdrawals",userId,stationId,admin,page],queryFn:async()=>{
   const r=await pickupDb.rpc("pickup_station_withdrawal_workspace",{_station_id:stationId,_offset:page*25});if(r.error)throw r.error;
   if(!Array.isArray(r.data?.withdrawals)||typeof r.data.enabled!=="boolean")throw Error("Invalid withdrawal response");return r.data as Workspace;
 },refetchInterval:20000,refetchOnWindowFocus:"always",retry:false});
 const value=Number(amount);const valid=amount.trim()!==""&&Number.isFinite(value)&&value>0&&value<=10000000&&Math.abs(value*100-Math.round(value*100))<0.00001&&name.trim().length>=2&&number.trim().length>=10;
 function edit(fn:(v:string)=>void,v:string){if(uncertain)return;request.current=null;fn(v);}
 async function submit(e:FormEvent){
   e.preventDefault();if(admin||!q.isSuccess||!q.data.can_request||!valid||value>q.data.available_balance||lock.current||uncertain)return;
   if(!window.confirm("Reserve "+feeText(value)+" for manual withdrawal to the specified Mobile Money account?"))return;
   lock.current=true;setBusy(true);setError("");setMessage("");
   try{request.current??=crypto.randomUUID();const r=await pickupDb.rpc("pickup_request_station_withdrawal",{_station_id:stationId,_request_key:request.current,_amount:value,_network:network,_account_name:name.trim(),_account_number:number.trim()});
     if(r.error){setError(pickupError(r.error));setUncertain(true);return;}if(typeof r.data!=="string")throw Error("Withdrawal response not confirmed");
     setMessage("Withdrawal reserved. Await administrator review.");setAmount("");setName("");setNumber("");request.current=null;setPage(0);
   }catch{setUncertain(true);setError("Request outcome is uncertain. Refresh your withdrawal history before attempting another request.");}
   finally{await q.refetch().catch(()=>undefined);setBusy(false);lock.current=false;}
 }
 async function decide(e:FormEvent){
   e.preventDefault();if(!admin||!action||lock.current||note.trim().length<5)return;
   const {row,decision}=action;if(decision==="paid"&&reference.trim().length<5)return;
   if(!window.confirm(decision==="processing"?"Reserve the one-time manual transfer authorization? Only transfer after a fresh successful authorization. Never retry a transfer if its outcome is uncertain.":decision==="paid"?"Confirm only after independently verifying the completed external transfer and its reference.":"Confirm this withdrawal decision?"))return;
   lock.current=true;setBusy(true);setError("");setMessage("");
   try{const r=await pickupDb.rpc("pickup_admin_decide_station_withdrawal",{_withdrawal_id:row.id,_decision:decision,_note:note.trim(),_reference:decision==="paid"?reference.trim():null});
     if(r.error)throw r.error;
     if(r.data==="processing")setMessage("Fresh manual transfer authorization recorded. Verify recipient and amount before sending once outside Kivora. If uncertain, reconcile the transaction; never send again.");
     else if(r.data==="already_processing")setMessage("Already processing. Do not send another transfer. Reconcile the existing attempt.");
     else if(r.data===decision||r.data==="already_"+decision)setMessage("Decision recorded. No external transfer initiated by Kivora.");
     else throw Error("Decision not confirmed");
     setAction(null);setNote("");setReference("");
   }catch(e){setError(pickupError(e)+". Verify the current status before taking any external action.");}
   finally{await q.refetch().catch(()=>undefined);setBusy(false);lock.current=false;}
 }
 if(q.isPending)return <div className="h-32 animate-pulse rounded-xl bg-muted" role="status" aria-label="Loading withdrawals"/>;
 if(q.isError)return <div className="rounded-xl border border-border p-3 text-sm">Withdrawal details unavailable. <Button type="button" variant="outline" onClick={()=>void q.refetch()}>Retry</Button></div>;
 const w=q.data;
 return <section className="min-w-0 space-y-3 border-t border-border pt-4">
 <h3 className="font-display text-lg font-bold">Withdrawals</h3>
 <div className="grid gap-2 sm:grid-cols-3">{[["Available after reservations",w.available_balance],["Reserved",w.reserved_balance],["Paid out",w.paid_total]].map(([label,amount])=><div key={String(label)} className="min-w-0 rounded-xl border border-border p-3"><p className="break-words text-lg font-bold">{feeText(Number(amount))}</p><p className="text-xs text-muted-foreground">{label}</p></div>)}</div>
 {!w.enabled&&<p className="text-sm text-muted-foreground">New withdrawal requests and transfer authorizations are disabled.</p>}
 {w.dispute_hold&&<p role="alert" className="rounded-xl bg-muted p-3 text-sm">Station funds require dispute review. New withdrawals and transfer authorizations are blocked.</p>}
 {!admin&&w.can_request&&!uncertain&&<form onSubmit={submit} className="space-y-3 rounded-xl border border-border p-3">
 <fieldset disabled={busy} className="space-y-3"><label className="block text-xs font-semibold">Amount (GH₵)<input className={field} type="number" min="0.01" max={Math.min(10000000,w.available_balance)} step="0.01" required value={amount} onChange={e=>edit(setAmount,e.target.value)}/></label>
 <label className="block text-xs font-semibold">Network<select className={field} value={network} onChange={e=>edit(setNetwork,e.target.value)}><option value="MTN">MTN MoMo</option><option value="TELECEL">Telecel Cash</option><option value="AT">AT Money</option></select></label>
 <label className="block text-xs font-semibold">Registered account name<input className={field} maxLength={100} required value={name} onChange={e=>edit(setName,e.target.value)}/></label>
 <label className="block text-xs font-semibold">Mobile Money number<input className={field} type="tel" maxLength={20} required value={number} onChange={e=>edit(setNumber,e.target.value)}/></label>
 <Button type="submit" disabled={!valid||value>w.available_balance||busy}>{busy?"Requesting…":"Request withdrawal"}</Button></fieldset>
 <p className="text-xs text-muted-foreground">Manual payouts only. Verify the destination before requesting. No PIN or OTP is required.</p></form>}
 <div className="space-y-2">{w.withdrawals.length===0?<p className="rounded-xl border border-border p-3 text-sm text-muted-foreground">No withdrawals yet.</p>:w.withdrawals.map(row=><article key={row.id} className="space-y-2 rounded-xl border border-border p-3">
 <div className="flex flex-wrap justify-between gap-2"><p className="font-bold">{feeText(row.amount)}</p><p className="text-xs font-semibold capitalize">{row.status}</p></div>
 <p className="break-words text-sm">{row.network} · {row.account_name} · {row.account_number}</p><p className="text-xs text-muted-foreground">{new Date(row.created_at).toLocaleString("en-GH")}</p>
 {row.payout_reference&&<p className="break-all text-xs">Payout reference: {row.payout_reference}</p>}
 {row.status==="processing"&&<p className="text-xs text-muted-foreground">Transfer authorization already recorded. Reconcile the existing transfer; do not send another.</p>}
 {admin&&!action&&<div className="flex flex-wrap gap-2">{(row.status==="pending"?[...(w.enabled&&!w.dispute_hold?["approved"]:[]),"rejected"]:row.status==="approved"?[...(w.enabled&&!w.dispute_hold?["processing"]:[]),"rejected"]:row.status==="processing"?["paid"]:[]).map(decision=><Button key={decision} type="button" variant="outline" disabled={busy} onClick={()=>{setAction({row,decision});setNote("");setReference("");}}>{({approved:"Approve",processing:"Authorize manual transfer",rejected:"Reject before transfer",paid:"Record verified payout"} as Record<string,string>)[decision]}</Button>)}</div>}
 {action?.row.id===row.id&&<form onSubmit={decide} className="space-y-2 rounded-xl bg-muted/50 p-3"><p className="text-sm font-semibold capitalize">Decision: {action.decision}</p><label className="block text-xs font-semibold">Audit note<textarea className={field} minLength={5} maxLength={500} required value={note} onChange={e=>setNote(e.target.value)}/></label>{action.decision==="paid"&&<label className="block text-xs font-semibold">Verified external payout reference<input className={field} minLength={5} maxLength={100} required value={reference} onChange={e=>setReference(e.target.value)}/></label>}<div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy||note.trim().length<5||(action.decision==="paid"&&reference.trim().length<5)}>Confirm decision</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>setAction(null)}>Cancel</Button></div></form>}
 </article>)}</div>
 <div className="flex justify-between gap-2"><Button type="button" variant="outline" disabled={page===0||busy} onClick={()=>setPage(p=>p-1)}>Previous</Button><Button type="button" variant="outline" disabled={(page+1)*25>=w.count||page*25>=10000||busy} onClick={()=>setPage(p=>p+1)}>Next</Button></div>
 {message&&<p role="status" className="rounded-xl bg-muted p-3 text-sm">{message}</p>}{error&&<p role="alert" className="break-words text-sm text-destructive">{error}</p>}
 </section>;
}
