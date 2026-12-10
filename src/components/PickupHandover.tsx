import {useState,useRef} from "react";
import {ShieldCheck,LockKeyhole,AlertTriangle,Loader2} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
export function PickupHandover({stationId,barcode,enabled,onChanged,onVerified,onBusyChange}:{stationId:string;barcode:string;enabled:boolean;onChanged:()=>Promise<unknown>;onVerified?:(barcode:string)=>void;onBusyChange?:(busy:boolean)=>void}){
 const [code,setCode]=useState(""),[sealed,setSealed]=useState(false),[present,setPresent]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[blocked,setBlocked]=useState(false),[verified,setVerified]=useState(false);
 const lock=useRef(false);
 async function submit(){
 if(!enabled||lock.current||blocked||verified||!sealed||!present||!/^\d{8}$/.test(code)||!/^KVP-[a-f0-9]{32}$/.test(barcode))return;
 if(!confirm("Confirm the customer is present, the sealed parcel is ready for immediate handover, and the customer voluntarily provided the collection code."))return;
 lock.current=true;setBusy(true);onBusyChange?.(true);setMessage("");
 try{
 const {data,error}=await(supabase as any).rpc("pickup_confirm_collection",{_station_id:stationId,_barcode:barcode,_code:code});
 if(error)throw error;
 if(data?.ok===true&&data.status==="collected"){
 setVerified(true);setBlocked(true);onVerified?.(barcode);
 setMessage("Collection verified. Hand over this sealed parcel now.");
 try{await onChanged();}catch{/* confirmed mutation remains confirmed; refresh separately */}
 }else if(data?.ok===false&&data.reason==="invalid_code"){
 const n=data.attempts_remaining;
 setMessage("Incorrect collection code."+(Number.isInteger(n)?" Attempts remaining: "+n+".":" Verify the status before retrying."));
 if(!Number.isInteger(n)||n<=0)setBlocked(true);
 }else if(data?.ok===false){setBlocked(true);setMessage(data.reason==="already_collected"?"Already collected. Do not hand over again.":"Collection code unavailable. Ask the customer to generate a new code when eligible.");}
 else throw Error("Unconfirmed collection result");
 }catch{setBlocked(true);setMessage("Collection could not be confirmed. Do not release the parcel. Refresh status and contact support if uncertain.");}
 finally{setCode("");setSealed(false);setPresent(false);setBusy(false);lock.current=false;onBusyChange?.(false);}
 }
 return <form onSubmit={e=>{e.preventDefault();void submit();}} className="space-y-4 rounded-xl border border-border bg-background p-4">
 <div className="flex items-start gap-3"><ShieldCheck size={24} className="shrink-0 text-primary"/><div><h3 className="font-bold">Secure customer collection</h3><p className="text-xs text-muted-foreground">Verify the eight-digit code for this exact barcode before handing over.</p></div></div>
 <p className="rounded-lg border border-border bg-card p-3 text-xs"><AlertTriangle size={16} className="mr-1 inline"/> Never open the parcel. Stop if the seal is broken or the exterior is damaged.</p>
 {verified?<p role="status" className="font-semibold text-success">Collection verified. Hand over this sealed parcel now.</p>:<>
 {!enabled&&<p role="status" className="text-xs text-muted-foreground">Collection actions are currently unavailable.</p>}
 <fieldset disabled={!enabled||busy||blocked} className="space-y-3 disabled:opacity-60">
 <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5 accent-primary" checked={present} onChange={e=>setPresent(e.target.checked)}/> Customer is physically present and voluntarily provided the code.</label>
 <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5 accent-primary" checked={sealed} onChange={e=>setSealed(e.target.checked)}/> Exterior intact and parcel sealed.</label>
 <label className="block text-sm font-semibold">Private collection code<Input aria-label="Customer collection code" type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,"").slice(0,8))} placeholder="8 digits" className="mt-2 min-h-14 text-center font-mono text-xl tracking-widest"/></label>
 <Button type="submit" className="min-h-12 w-full" disabled={!enabled||busy||blocked||!sealed||!present||!/^\d{8}$/.test(code)}>{busy?<Loader2 size={18} className="animate-spin"/>:<LockKeyhole size={18}/>} {busy?"Verifying…":"Verify and confirm collection"}</Button>
 </fieldset>
 {blocked&&<Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={async()=>{if(lock.current)return;lock.current=true;setBusy(true);onBusyChange?.(true);try{setCode("");setSealed(false);setPresent(false);await onChanged();setMessage("Status refreshed. Scan the parcel again before retrying. Contact support if the previous handover is uncertain.");}catch{setMessage("Status unavailable. Do not hand over.");}finally{lock.current=false;setBusy(false);onBusyChange?.(false);}}}>Refresh parcel status</Button>}
 </>}
 {message&&!verified&&<p role="alert" className="rounded-lg border border-border bg-card p-3 text-sm">{message}</p>}
 </form>;
}
