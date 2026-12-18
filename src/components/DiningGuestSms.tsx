import {useId,useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {diningSmsAction} from "@/lib/dining-sms.functions";
const field="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm";
const button="min-h-11 rounded-lg border border-border px-3 text-sm font-semibold disabled:opacity-50";
export function DiningGuestSms({token,slug,secret}:{token:string;slug:string;secret:string}){
 const uid=useId();const action=useServerFn(diningSmsAction);const cred={token,slug,secret};
 const q=useQuery({queryKey:["dining-sms",uid,slug,token],queryFn:()=>action({data:{...cred,action:"status"}}),retry:false,refetchInterval:20000});
 const [phone,setPhone]=useState("");const [code,setCode]=useState("");const [consent,setConsent]=useState(false);const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");const lock=useRef(false);
 async function run(kind:"start"|"verify"|"revoke"){
  if(lock.current)return;lock.current=true;setBusy(true);setMessage("");
  try{
   const result=await action({data:kind==="start"?{...cred,action:kind,phone}:kind==="verify"?{...cred,action:kind,code}:{...cred,action:kind}});
   if(result.status==="invalid")setMessage("Code incorrect or expired.");
   if(result.status==="code")setMessage("Check your phone for the verification code. One code per visit.");
   if(result.status==="unavailable")setMessage("SMS unavailable for this visit. Follow your order on this page.");
   if(kind!=="start")setCode("");if(kind==="revoke")setPhone("");
   await q.refetch();
  }catch{setMessage("SMS service unavailable. You can still order normally.");}
  finally{lock.current=false;setBusy(false);}
 }
 const status=q.data?.status;
 if(!status||status==="disabled")return null;
 return <section className="space-y-2 rounded-lg border border-border p-3"><h3 className="font-bold">Optional SMS updates</h3>
 {status==="new"?<><p className="text-sm">Receive order and payment updates for this visit only. No account required.</p><label className="block text-sm">Your phone number<input className={field} type="tel" autoComplete="tel-national" value={phone} maxLength={10} onChange={e=>setPhone(e.target.value.replace(/\D/g,""))}/></label><label className="flex gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I agree to receive transactional SMS for this visit.</label><button type="button" className={button} disabled={busy||!consent||!/^0\d{9}$/.test(phone)} onClick={()=>void run("start")}>Send verification code</button></>:status==="code"?<><label className="block text-sm">SMS verification code<input className={field} inputMode="numeric" autoComplete="one-time-code" value={code} maxLength={6} onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/></label><button type="button" className={button} disabled={busy||!/^\d{6}$/.test(code)} onClick={()=>void run("verify")}>Verify number</button></>:status==="verified"?<p className="text-sm">SMS updates enabled for this visit.</p>:<p className="text-sm">SMS updates unavailable or stopped. Follow orders here.</p>}
 {status==="verified"||status==="code"?<button type="button" className={button} disabled={busy} onClick={()=>void run("revoke")}>Stop SMS updates</button>:null}
 {message?<p role="status" className="text-sm">{message}</p>:null}
 </section>;
}
