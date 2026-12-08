import {useRef,useState,type FormEvent} from "react";
import {useQuery} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {pickupDb,pickupError,feeText} from "./ApprovedStationTools";

type Mode="prepaid_only"|"transport_prepaid"|"trusted_full_cod"|"limited_full_cod";
type Row={partnership_id:string;station_name:string;station_code:string;cod_capable:boolean;cod_fee:number|null;mode:Mode;maximum_total:number;agreement_changed:boolean};
const modes:{value:Mode;label:string;description:string}[]=[
 {value:"prepaid_only",label:"Prepaid only",description:"Customers pay the entire order before dispatch."},
 {value:"transport_prepaid",label:"Transport prepaid",description:"Customers pay transport first, then the remaining amount at the station. All customers must pass eligibility checks."},
 {value:"trusted_full_cod",label:"Trusted customers only",description:"Full payment at the station, restricted to customers with a verified paid pickup collection history."},
 {value:"limited_full_cod",label:"Limited full COD",description:"Eligible customers may pay the entire amount at the station, subject to your limit and the platform first-time limit."},
];
const field="mt-1 min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm";
function PolicyCard({row,onSaved}:{row:Row;onSaved:()=>Promise<unknown>}){
 const [mode,setMode]=useState<Mode>(row.mode);const [limit,setLimit]=useState(row.maximum_total?String(row.maximum_total):"");
 const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");const [error,setError]=useState("");const lock=useRef(false);
 const n=Number(limit);const valid=mode==="prepaid_only"||(row.cod_capable&&limit.trim()!==""&&Number.isFinite(n)&&n>0&&n<=100000&&Math.abs(n*100-Math.round(n*100))<0.000001);
 async function save(e:FormEvent){
  e.preventDefault();if(!valid||lock.current)return;
  if(!window.confirm("Save COD policy for "+row.station_name+"? This changes preparation settings only. No COD order will be enabled."))return;
  lock.current=true;setBusy(true);setError("");setMessage("");
  try{const r=await pickupDb.rpc("pickup_set_cod_policy",{_partnership_id:row.partnership_id,_mode:mode,_maximum_total:mode==="prepaid_only"?0:n});
   if(r.error)throw r.error;setMessage("Policy saved. COD checkout remains unavailable.");await onSaved();
  }catch(e){setError(pickupError(e));}finally{setBusy(false);lock.current=false;}
 }
 return <article className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4">
 <div><h3 className="font-bold break-words">{row.station_name}</h3><p className="text-xs text-muted-foreground">{row.station_code}</p></div>
 <p className="text-sm">Agreed COD service fee: <strong>{row.cod_fee==null?"Not agreed":feeText(row.cod_fee)}</strong></p>
 {!row.cod_capable&&<p className="rounded-xl bg-muted p-3 text-sm">The station must be approved for COD and both parties must accept a COD fee before opt-in.</p>}
 {row.agreement_changed&&<p role="alert" className="rounded-xl bg-muted p-3 text-sm">The pricing agreement changed. COD opt-in must be renewed.</p>}
 <form className="space-y-3" onSubmit={save}><fieldset disabled={busy} className="min-w-0 space-y-2">
 <legend className="mb-2 text-xs font-bold">Payment policy</legend>
 {modes.map(m=><label key={m.value} className="flex min-h-12 items-start gap-3 rounded-xl border border-border p-3"><input type="radio" name={"cod-"+row.partnership_id} checked={mode===m.value} disabled={m.value!=="prepaid_only"&&!row.cod_capable} onChange={()=>setMode(m.value)} className="mt-1"/><span className="min-w-0"><span className="block text-sm font-semibold">{m.label}</span><span className="block text-xs text-muted-foreground">{m.description}</span></span></label>)}
 {mode!=="prepaid_only"&&<label className="block text-xs font-semibold">Maximum total order value (GH₵)<input className={field} required type="number" min="0.01" max="100000" step="0.01" value={limit} onChange={e=>setLimit(e.target.value)}/></label>}
 <Button type="submit" disabled={!valid||busy}>{busy?"Saving…":"Save policy"}</Button></fieldset></form>
 {message&&<p role="status" className="text-sm">{message}</p>}{error&&<p role="alert" className="break-words text-sm text-destructive">{error}</p>}
 </article>;
}
export function PickupCodPolicies({userId}:{userId:string}){
 const [page,setPage]=useState(0);
 const q=useQuery({queryKey:["pickup-cod-policy",userId,page],queryFn:async()=>{
  const r=await pickupDb.rpc("pickup_cod_policy_workspace",{_offset:page*25});
  if(r.error)throw r.error;if(!Array.isArray(r.data?.partnerships)||typeof r.data.policy_enabled!=="boolean")throw Error("Invalid COD policy response");
  return r.data as {policy_enabled:boolean;first_time_limit:number;checkout_enabled:boolean;partnerships:Row[]};
 },refetchOnWindowFocus:"always",refetchInterval:20000,retry:false});
 if(q.isPending)return <div className="h-32 animate-pulse rounded-xl bg-muted" role="status" aria-label="Loading COD policies"/>;
 if(q.isError)return <div role="alert" className="rounded-xl border border-border p-3 text-sm">COD settings unavailable. <Button variant="outline" onClick={()=>void q.refetch()}>Retry</Button></div>;
 return <section className="space-y-3"><h2 className="font-display text-xl font-bold">Cash on delivery policies</h2>
 <p className="rounded-xl bg-muted p-3 text-sm">Preparation only. COD checkout, station cash collection and remittance are not available yet. {q.data.policy_enabled?"Eligibility preview is enabled.":"Platform COD eligibility is disabled."} First-time customer platform cap: {q.data.first_time_limit>0?feeText(q.data.first_time_limit):"Not configured"}.</p>
 <p className="text-sm text-muted-foreground">Each partnership has its own opt-in. Customers must have a recently verified phone and no unresolved COD orders or open disputes. New pricing agreements require fresh consent.</p>
 {q.data.partnerships.length===0?<p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">No active partnerships.</p>:q.data.partnerships.map(row=><PolicyCard key={row.partnership_id+":"+row.mode+":"+row.maximum_total+":"+row.agreement_changed} row={row} onSaved={()=>q.refetch()}/>)}
 <div className="flex justify-between gap-2"><Button variant="outline" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-xs">Page {page+1}</span><Button variant="outline" disabled={q.data.partnerships.length<25||page*25>=10000} onClick={()=>setPage(p=>p+1)}>Next</Button></div>
 </section>;
}
