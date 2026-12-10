import {useRef,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {ArrowDownToLine,ShieldCheck,RefreshCw} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
type RecordRow={id:string;amount:number;network:string;status:string;account_number:string;created_at:string};
type Workspace={enabled:boolean;can_request:boolean;dispute_hold:boolean;available_balance:number;reserved_balance:number;paid_total:number;released_total:number;count:number;withdrawals:RecordRow[]};
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function PickupStationWithdrawals({stationId,userId,visible}:{stationId:string;userId:string;visible:boolean}){
 const qc=useQueryClient();
 const [page,setPage]=useState(0),[amount,setAmount]=useState(""),[network,setNetwork]=useState("MTN"),[name,setName]=useState(""),[phone,setPhone]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const storageKey="kivora-pickup-withdrawal-pending:"+userId+":"+stationId;
 const [pending,setPending]=useState<string|null>(()=>{try{return localStorage.getItem(storageKey);}catch{return null;}});
 const lock=useRef(false);
 const q=useQuery({queryKey:["pickup-station-withdrawals",userId,stationId,page],retry:false,refetchInterval:30000,queryFn:async()=>{
 const {data,error}=await(supabase as any).rpc("pickup_station_withdrawal_workspace",{_station_id:stationId,_offset:page*25});
 if(error)throw error;
 if(!data||!["enabled","can_request","dispute_hold"].every(k=>typeof data[k]==="boolean")||!["available_balance","reserved_balance","paid_total","released_total"].every(k=>finite(data[k]))||!Number.isSafeInteger(data.count)||data.count<0||!Array.isArray(data.withdrawals)||data.withdrawals.length>25||!data.withdrawals.every((r:RecordRow)=>r&&validId(r.id)&&finite(r.amount)&&typeof r.account_number==="string"&&typeof r.status==="string"))throw Error("Invalid withdrawal workspace");
 return data as Workspace;
 }});
 const w=q.isSuccess?q.data:undefined;
 const money=(n:number|undefined)=>!visible?"GH₵ ••••":n===undefined?"—":new Intl.NumberFormat("en-GH",{style:"currency",currency:"GHS"}).format(n);
 const n=Number(amount);
 const valid=/^\d+(\.\d{1,2})?$/.test(amount)&&n>0&&n<=10000000&&n<=(w?.available_balance??0)&&/^0\d{9}$/.test(phone)&&name.trim().length>=2&&name.trim().length<=100;
 const ready=!!w?.enabled&&!!w.can_request&&!w.dispute_hold&&!q.isFetching&&!pending&&!busy;
 async function submit(){
 if(lock.current||!ready||!valid)return;
 if(!confirm("Request GH₵ "+n.toFixed(2)+" to "+network+" "+phone+" ("+name.trim()+")? This reserves your balance for administrator review; it is not an instant transfer."))return;
 lock.current=true;setBusy(true);setMessage("");
 const key=crypto.randomUUID();
 try{
 if(localStorage.getItem(storageKey)){setPending(localStorage.getItem(storageKey));throw Error("An earlier request needs review");}
 localStorage.setItem(storageKey,key);setPending(key);
 }catch{setMessage("Unable to reserve a safe request identifier. Check your browser storage and previous requests.");lock.current=false;setBusy(false);return;}
 try{
 const {data,error}=await(supabase as any).rpc("pickup_request_station_withdrawal",{_station_id:stationId,_request_key:key,_amount:n,_network:network,_account_name:name.trim(),_account_number:phone});
 if(error||!validId(data))throw Error("Request outcome unavailable");
 setMessage("Withdrawal request recorded. Await administrator review.");setAmount("");setName("");setPhone("");setPage(0);
 await qc.invalidateQueries({queryKey:["pickup-station-withdrawals",userId,stationId]});
 try{localStorage.removeItem(storageKey);setPending(null);}catch{setMessage("Request recorded. Review history before making another request.");}
 }catch{setMessage("Request outcome could not be confirmed. Do not submit another request until you have checked your history or contacted support.");}
 finally{lock.current=false;setBusy(false);}
 }
 return <section className="min-w-0 space-y-4 rounded-2xl border border-border bg-card p-4">
 <header className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-lg font-bold"><ArrowDownToLine size={21} className="text-primary"/> Withdrawals</h3><Button variant="outline" disabled={busy||q.isFetching} onClick={()=>q.refetch()}><RefreshCw size={16}/>Refresh</Button></header>
 <div className="grid gap-2 sm:grid-cols-3">{[{label:"Available ledger balance",value:w?.available_balance},{label:"Reserved for withdrawal",value:w?.reserved_balance},{label:"Total paid out",value:w?.paid_total}].map(t=><div key={t.label} className="rounded-xl border border-border bg-background p-3"><p className="text-xs text-muted-foreground">{t.label}</p><p className="mt-1 break-words text-xl font-bold">{money(t.value)}</p></div>)}</div>
 {q.isPending?<p role="status" className="text-sm">Checking withdrawal records…</p>:q.isError?<p role="alert" className="text-sm">Withdrawal information unavailable. Requests blocked.</p>:w&&<><p className="flex items-start gap-2 rounded-lg bg-muted p-3 text-sm"><ShieldCheck size={20} className="shrink-0 text-primary"/>{!w.enabled?"Withdrawal requests are currently disabled.":w.dispute_hold?"Your balance requires dispute review.":!w.can_request?"A request is outstanding or your station is not currently eligible.":"Eligible to request a manual payout for administrator review."}</p>
 {w.enabled&&w.can_request&&!w.dispute_hold&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void submit();}}><fieldset disabled={!ready} className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Amount (GH₵)<Input className="mt-1 min-h-11" inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label><label className="text-sm font-semibold">Mobile Money network<select className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3" value={network} onChange={e=>setNetwork(e.target.value)}><option value="MTN">MTN</option><option value="TELECEL">Telecel</option><option value="AT">AT</option></select></label><label className="text-sm font-semibold">Registered account name<Input className="mt-1 min-h-11" maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label><label className="text-sm font-semibold">Mobile Money number<Input className="mt-1 min-h-11" inputMode="tel" maxLength={10} value={phone} onChange={e=>setPhone(e.target.value)}/></label></fieldset><Button type="submit" className="min-h-12 w-full" disabled={!ready||!valid}>{busy?"Submitting…":"Request withdrawal"}</Button></form>}
 {pending&&<div role="alert" className="space-y-2 rounded-lg border border-border p-3 text-sm"><p>A prior request may have been recorded. Review withdrawal history and contact support if its outcome is uncertain. New requests are blocked on this browser.</p><Button variant="outline" disabled={busy||q.isFetching} onClick={async()=>{const r=await q.refetch();if(r.isSuccess&&confirm("I have checked the withdrawal history and confirmed the earlier request outcome. Clear this local warning?")){try{localStorage.removeItem(storageKey);setPending(null);}catch{setMessage("Could not clear local warning.");}}}}>Review and clear warning</Button></div>}
 {message&&<p role="status" className="rounded-lg bg-muted p-3 text-sm">{message}</p>}
 <h4 className="font-bold">Withdrawal history</h4><p className="text-xs text-muted-foreground">{w.count} requests</p>{!w.withdrawals.length&&<p className="text-sm text-muted-foreground">No requests on this page.</p>}{w.withdrawals.map(r=><article key={r.id} className="space-y-2 rounded-xl border border-border p-3"><div className="flex flex-wrap justify-between gap-2"><strong>{money(r.amount)}</strong><span className="rounded bg-muted px-2 py-1 text-xs capitalize">{r.status}</span></div><p className="text-sm">{r.network} · ••••••{r.account_number.slice(-4)}</p><p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString("en-GH",{timeZone:"Africa/Accra"})}</p></article>)}<div className="flex flex-wrap justify-between gap-2"><span className="text-xs text-muted-foreground">Page {page+1}</span><div className="flex gap-2"><Button variant="outline" disabled={busy||q.isFetching||page===0} onClick={()=>setPage(p=>p-1)}>Previous</Button><Button variant="outline" disabled={busy||q.isFetching||page>=400||(page+1)*25>=w.count} onClick={()=>setPage(p=>p+1)}>Next</Button></div></div></>}
 </section>;
}
