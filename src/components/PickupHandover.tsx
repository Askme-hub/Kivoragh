import {useState,useRef} from "react";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
export function PickupHandover({stationId,barcode,enabled,onChanged}:{stationId:string;barcode:string;enabled:boolean;onChanged:()=>Promise<unknown>}){
 const [code,setCode]=useState(""),[sealed,setSealed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[blocked,setBlocked]=useState(false);
 const lock=useRef(false);
 async function submit(){
 if(!enabled||lock.current||blocked||!sealed||!/^\d{8}$/.test(code)||!/^KVP-[a-f0-9]{32}$/.test(barcode))return;
 if(!confirm("Confirm the customer is present, the sealed parcel is ready for immediate handover, and the customer voluntarily provided the collection code."))return;
 lock.current=true;setBusy(true);setMessage("");
 try{const {data,error}=await(supabase as any).rpc("pickup_confirm_collection",{_station_id:stationId,_barcode:barcode,_code:code});setCode("");setSealed(false);if(error)throw error;
 if(data?.ok===true&&data.status==="collected"){setBlocked(true);setMessage("Collection verified. Hand over the sealed parcel now.");await onChanged();}
 else if(data?.ok===false){if(data.reason==="invalid_code"){setMessage("Incorrect collection code. Attempts remaining: "+String(data.attempts_remaining??"unknown"));if(data.attempts_remaining===0)setBlocked(true);}else{setBlocked(true);setMessage(data.reason==="already_collected"?"Already collected. Do not hand over again.":"Collection code expired or unavailable. Ask customer to generate a new code when eligible.");}}
 else throw Error("Unconfirmed handover result. Do not release parcel.");
 }catch(e:any){setBlocked(true);setMessage((e?.message??"Collection status unknown.")+" Do not release the parcel until verified.");}
 finally{setBusy(false);lock.current=false;}
 }
 return <div className="space-y-2 rounded-lg border border-border p-3"><h3 className="font-bold text-sm">Customer collection verification</h3><p className="text-xs text-muted-foreground">Never open a parcel. Only hand it over after successful code verification. Stop and contact support if the seal is damaged.</p>{!enabled?<p className="text-xs">Collection verification is disabled.</p>:<><label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={sealed} disabled={busy||blocked} onChange={e=>setSealed(e.target.checked)}/>Customer present; exterior intact and parcel sealed.</label><Input aria-label="Customer collection code" type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={code} disabled={busy||blocked} onChange={e=>setCode(e.target.value.replace(/\D/g,"").slice(0,8))} placeholder="8-digit collection code"/><Button disabled={busy||blocked||!sealed||!/^\d{8}$/.test(code)} onClick={submit}>{busy?"Verifying…":"Verify and confirm collection"}</Button>{blocked&&<Button variant="outline" size="sm" disabled={busy} onClick={async()=>{setCode("");setSealed(false);await onChanged();setBlocked(false);}}>Refresh parcel status</Button>}</>}{message&&<p role="status" className="text-xs font-semibold">{message}</p>}</div>;
}
