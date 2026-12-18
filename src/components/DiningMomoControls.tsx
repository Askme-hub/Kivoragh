import {useId,useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {diningMomoAction} from "@/lib/dining-momo.functions";
import {useServerFn} from "@tanstack/react-start";
const money=(n:number)=>"GH₵ "+Number(n).toFixed(2);
type Quote={menu_total:number;provider_fee:number;total_to_pay:number;currency:string};
type PaymentState={available:boolean;state?:string;stage?:string;quote?:Quote|null;message?:string;menu_total?:number;provider_fee?:number;total_to_pay?:number};
type Bill={state:string;amount:number;visit_id:string};
const button="min-h-11 w-full rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50";
const field="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm";
export function DiningMomoControls({token,slug,secret}:{token:string;slug:string;secret:string}){
 const id=useId();const args={token,slug,secret};const action=useServerFn(diningMomoAction);
 const live=useQuery({queryKey:["dining-live-bill-shell",slug,token,id],queryFn:async()=>{
  const {data,error}=await (supabase as any).rpc("dine_in_live_guest_status",{_token:token,_slug:slug,_secret:secret});
  if(error)throw Error("Restaurant bill unavailable");return data as {bill:Bill|null}|null;
 },retry:false,refetchInterval:15000});
 const bill=live.data?.bill;
 const quote=useQuery({queryKey:["dining-momo-quote",slug,token,id,bill?.visit_id],enabled:bill?.state==="requested",queryFn:async()=>await action({data:{...args,action:"quote"}}) as PaymentState,retry:false});
 const status=useQuery({queryKey:["dining-momo-status",slug,token,id,bill?.visit_id],enabled:bill?.state==="requested",queryFn:async()=>await action({data:{...args,action:"status"}}) as PaymentState,retry:false,refetchInterval:15000});
 const [payer,setPayer]=useState("");const [channel,setChannel]=useState<"MTN"|"TELECEL"|"AT">("MTN");const [otp,setOtp]=useState("");const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");const [local,setLocal]=useState<PaymentState|null>(null);const lock=useRef(false);
 if(!bill)return null;
 const current=status.data?.state?status.data:local;
 const q=quote.data?.quote;
 const pending=!!current?.state;
 const awaitingCode=current?.state==="claimed"&&current.stage==="otp_ready";
 async function send(code:boolean){
  if(lock.current||!/^0[0-9]{9}$/.test(payer)||(!code&&!q))return;
  if(!code&&!window.confirm("Request Mobile Money payment of "+money(q!.total_to_pay)+" including provider fee "+money(q!.provider_fee)+"?"))return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   const result=await action({data:code?{...args,action:"otp",payer,channel,otp}:{...args,action:"start",payer,channel,fee:Number(q!.provider_fee),total:Number(q!.total_to_pay)}}) as PaymentState;
   setLocal(result);if(!result.available)setMessage(result.message??"Payment not available.");
  }catch{setMessage("Payment status uncertain. Check status before trying again.");setLocal({available:true,state:"claimed",stage:"review"});}
  finally{setOtp("");await status.refetch();await live.refetch();lock.current=false;setBusy(false);}
 }
 return <section className="space-y-3 rounded-xl border border-border bg-card p-4"><h3 className="font-bold">Restaurant checkout</h3><div className="flex justify-between text-sm"><span>Meal total</span><strong>{money(bill.amount)}</strong></div>
 {bill.state==="cash_received"||bill.state==="momo_received"||current?.state==="paid"?<p className="font-bold text-success-ink">Payment recorded. Ask staff for your receipt.</p>:<>
 {q&&!pending?<><div className="flex justify-between text-sm"><span>Provider fee</span><strong>{money(q.provider_fee)}</strong></div><div className="flex justify-between border-t border-border pt-2 font-bold"><span>Total payable by MoMo</span><span>{money(q.total_to_pay)}</span></div></>:pending&&current?.total_to_pay!=null?<p className="font-bold">Original total: {money(current.total_to_pay)}</p>:null}
 {current?.state==="failed"?<p className="text-sm">Verified unsuccessful payment. Ask staff about paying cash. No automatic retry.</p>:current?.state==="review"?<p className="text-sm">Payment requires support review. Do not pay again.</p>:pending&&!awaitingCode?<p className="text-sm">Check your phone for the approval prompt. Wait for verified status before paying again.</p>:q||awaitingCode?<><label className="block text-xs font-semibold">Network<select className={field} disabled={busy} value={channel} onChange={e=>setChannel(e.target.value as "MTN"|"TELECEL"|"AT")}><option>MTN</option><option>TELECEL</option><option>AT</option></select></label><label className="block text-xs font-semibold">Mobile Money number<input className={field} inputMode="tel" autoComplete="tel-national" maxLength={10} value={payer} onChange={e=>setPayer(e.target.value.replace(/\D/g,""))} disabled={busy}/></label>{awaitingCode?<><p className="text-xs">Enter the SMS verification code sent by Moolre. Never enter your Mobile Money PIN here. Use the same network and phone number.</p><label className="block text-xs font-semibold">SMS verification code<input className={field} value={otp} autoComplete="one-time-code" inputMode="numeric" maxLength={10} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))} disabled={busy}/></label></>:null}<button className={button} type="button" disabled={busy||!/^0[0-9]{9}$/.test(payer)||(awaitingCode&&!/^\d{4,10}$/.test(otp))} onClick={()=>void send(awaitingCode)}>{busy?"Checking…":awaitingCode?"Verify code": "Request Mobile Money payment"}</button></>:<p className="text-sm text-muted-foreground">Mobile Money not available. Ask staff for payment options.</p>}
 {pending?<button type="button" className="min-h-11 rounded-xl border border-border px-4 text-sm font-bold" disabled={busy||status.isFetching} onClick={()=>{void status.refetch();void live.refetch();}}>Check payment status</button>:null}
 {message?<p role="status" className="text-sm">{message}</p>:null}</>}
 </section>;
}
