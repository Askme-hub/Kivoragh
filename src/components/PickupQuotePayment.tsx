import {pickupLocationMatches} from "@/lib/pickup-location-match";
import {useState,useRef} from "react";
import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {Link} from "@tanstack/react-router";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {reviewPickupQuote,beginPickupPayment,submitPickupPaymentOtp} from "@/lib/pickup-payment.functions";
import {checkMoolrePayment} from "@/lib/moolre.functions";
import {supabase} from "@/integrations/supabase/client";
const money=(n:number)=>"GH₵ "+Number(n).toFixed(2);
type Review={enabled:boolean;already_prepared:boolean;order_id?:string;station_name:string;station_code:string;station_address:string;station_region:string;station_town:string;product_subtotal:number;handling_fee:number;transport_fee:number;total:number;quote_expires_at:string;items:{product_id:string;name:string;qty:number;price:number}[]};
export function PickupQuoteReview({quoteId,accountId,onPrepared,location}:{quoteId:string;accountId:string;onPrepared:()=>Promise<unknown>;location:{region:string;town:string}}){
 const review=useServerFn(reviewPickupQuote),begin=useServerFn(beginPickupPayment);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[name,setName]=useState(""),[phone,setPhone]=useState(""),[payer,setPayer]=useState(""),[channel,setChannel]=useState<"MTN"|"TELECEL"|"AT">("MTN"),[orderId,setOrderId]=useState("");
 const lock=useRef(false);
 const q=useQuery({queryKey:["pickup-review",accountId,quoteId,location.region,location.town],enabled:open,retry:false,queryFn:async()=>await review({data:{quote_id:quoteId}}) as Review});
 const r=q.data;
 const valid=!!r&&pickupLocationMatches({region:r.station_region,town:r.station_town},location)&&!r.already_prepared&&Array.isArray(r.items)&&r.items.length>0&&[r.total,r.product_subtotal,r.handling_fee,r.transport_fee].every(n=>Number.isFinite(n)&&n>=0)&&r.total>0&&Math.round(r.total*100)===Math.round((r.product_subtotal+r.handling_fee+r.transport_fee)*100);
 async function pay(){
 if(!valid||!r||!r.enabled||lock.current||!q.isSuccess||q.isFetching||orderId||Date.parse(r.quote_expires_at)<=Date.now())return;
 if(!confirm("Accept this exact quotation and request "+money(r.total)+" by Mobile Money? Do not also place an ordinary checkout order for these items."))return;
 lock.current=true;setBusy(true);setMessage("");
 try{const result=await begin({data:{quote_id:quoteId,location,expected_total:r.total,items:r.items.map(i=>({product_id:i.product_id,qty:i.qty,price:i.price})),delivery_name:name,delivery_phone:phone,channel,payer}});setOrderId(result.order_id);setMessage("Payment request recorded. Open order to verify or submit the payment OTP.");await onPrepared();}
 catch(e:any){setMessage((e?.message??"Payment status unknown")+". Check your orders before attempting another purchase.");await q.refetch();}
 finally{lock.current=false;setBusy(false);}
 }
 const existing=orderId||r?.order_id;
 return <div className="space-y-2 border-t border-border pt-2"><Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>setOpen(v=>!v)}>{open?"Close review":"Review quotation"}</Button>{open&&<>{q.isPending?<p>Checking exact prices…</p>:q.isError?<p>Quotation unavailable. <button onClick={()=>q.refetch()}>Retry</button></p>:existing?<Link to="/orders/$id" params={{id:existing}} className="block font-bold text-primary">Open order and payment status</Link>:valid&&r?<><p className="font-semibold">{r.station_name} · {r.station_code}</p><p>{r.station_address}</p>{r.items.map(i=><div key={i.product_id} className="flex justify-between gap-2"><span>{i.name} × {i.qty}</span><span>{money(i.price*i.qty)}</span></div>)}{[["Products",r.product_subtotal],["Station handling",r.handling_fee],["Transport",r.transport_fee],["Total",r.total]].map(([label,n])=><div key={String(label)} className="flex justify-between font-semibold"><span>{label}</span><span>{money(Number(n))}</span></div>)}{!r.enabled?<p>Payment is not open yet.</p>:<><Input value={name} maxLength={100} onChange={e=>setName(e.target.value)} placeholder="Collection name" disabled={busy}/><Input value={phone} maxLength={20} onChange={e=>setPhone(e.target.value)} placeholder="Contact phone" disabled={busy}/><select aria-label="Mobile Money network" className="w-full rounded border border-border bg-background p-2" value={channel} disabled={busy} onChange={e=>setChannel(e.target.value as typeof channel)}><option value="MTN">MTN</option><option value="TELECEL">Telecel</option><option value="AT">AT</option></select><Input value={payer} maxLength={20} onChange={e=>setPayer(e.target.value)} placeholder="Mobile Money number" disabled={busy}/><Button type="button" disabled={busy||name.trim().length<2||phone.trim().length<9||payer.trim().length<9||q.isFetching} onClick={pay}>{busy?"Submitting…":"Accept quotation and pay"}</Button></>}</>:<p>Unable to verify quotation amounts.</p>}{message&&<p role="status">{message}</p>}</>}</div>;
}
export function PickupPaymentRecovery({orderId,accountId}:{orderId:string;accountId:string}){
 const otpFn=useServerFn(submitPickupPaymentOtp),check=useServerFn(checkMoolrePayment);
 const [otp,setOtp]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");const lock=useRef(false);
 const q=useQuery({queryKey:["pickup-payment-recovery",accountId,orderId],retry:false,refetchInterval:10000,queryFn:async()=>{const r=await(supabase as any).rpc("pickup_customer_payment_workspace",{_order_id:orderId});if(r.error)throw Error("Payment unavailable");return r.data;}});
 const r=q.data;
 async function act(sendOtp:boolean){if(lock.current||!q.isSuccess||r?.partner!==true||r?.grouped!==false||!r.request_reserved||sendOtp&&(!r.otp_available||!/^\d{4,10}$/.test(otp)))return;lock.current=true;setBusy(true);setMessage("");try{if(sendOtp){const result=await otpFn({data:{order_id:orderId,otp}});setOtp("");setMessage(result.stage==="prompt"?"Approve the Mobile Money prompt, then check payment.":result.stage==="otp_required"?"Check the SMS code and try again if eligible.":"Check payment status before any further action.");}else{const result=await check({data:{order_id:orderId}});setMessage(result.status==="paid"?"Payment verified.":result.status==="pending"?"Payment not confirmed yet. Do not pay again.":"Payment needs review. Contact support before paying again.");}await q.refetch();}catch{setMessage("Payment status uncertain. Do not pay again. Check status or contact support.");}finally{setBusy(false);lock.current=false;}}
 if(!q.isSuccess||r?.partner!==true||r?.grouped!==false)return null;
 return <section className="mt-4 space-y-3 rounded-xl border border-border bg-card p-4"><h2 className="font-bold">Pickup payment status</h2><p className="text-sm">{money(r.amount)} · {r.payment_status}</p>{r.requires_review?<p className="text-sm">Contact support. Do not pay again.</p>:r.payment_status==="paid"?<p className="text-sm">Payment confirmed.</p>:!r.request_reserved?<p className="text-sm">No payment reserved. Return to your quotation.</p>:<><p className="text-xs">Approve the Mobile Money request on your phone. Never share your Mobile Money PIN.</p>{r.otp_available&&<><Input type="password" inputMode="numeric" maxLength={10} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))} placeholder="Moolre SMS verification code" disabled={busy}/><Button type="button" disabled={busy||!/^\d{4,10}$/.test(otp)} onClick={()=>act(true)}>Submit payment OTP</Button></>}<Button type="button" variant="outline" disabled={busy} onClick={()=>act(false)}>Check payment status</Button></>}{message&&<p role="status" className="text-xs">{message}</p>}</section>;
}
