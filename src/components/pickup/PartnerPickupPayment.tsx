import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link, useRouter } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Loader2, ShieldCheck, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { startPartnerPickupPayment, submitPartnerPickupOtp } from "@/lib/pickup-payment.functions";
import { checkMoolrePayment } from "@/lib/moolre.functions";
import { pickupDb, feeText } from "./ApprovedStationTools";

const field="mt-1 min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm";
type ReviewedItem={product_id:string;name:string;qty:number;price:number};
type Network="MTN"|"TELECEL"|"AT";

export function PartnerPickupPaymentForm({quoteId,userId,total,items,disabled,onRefresh}:{quoteId:string;userId:string;total:number;items:ReviewedItem[];disabled:boolean;onRefresh:()=>Promise<unknown>}){
  const router=useRouter();const qc=useQueryClient();
  const start=useServerFn(startPartnerPickupPayment);
  const [name,setName]=useState("");const [phone,setPhone]=useState("");const [payer,setPayer]=useState("");const [channel,setChannel]=useState<Network>("MTN");
  const [busy,setBusy]=useState(false);const [uncertain,setUncertain]=useState(false);const [orderId,setOrderId]=useState("");const lock=useRef(false);
  const valid=name.trim().length>=2&&/^[0-9+ ()-]{7,20}$/.test(phone.trim())&&/^[0-9+ ()-]{9,20}$/.test(payer.trim())&&Number.isFinite(total)&&total>0&&items.length>0;
  async function pay(e:FormEvent){
    e.preventDefault();if(disabled||!valid||lock.current||uncertain||orderId)return;
    if(!window.confirm("Start a separate prepaid pickup order for "+feeText(total)+"? Do not also pay for the same items using ordinary checkout."))return;
    lock.current=true;setBusy(true);
    try{
      const r=await start({data:{quote_id:quoteId,expected_total:total,expected_items:items.map(i=>({product_id:i.product_id,qty:i.qty,price:Number(i.price)})),
        delivery_name:name.trim(),delivery_phone:phone.trim(),channel,payer:payer.trim()}});
      if(typeof r.order_id!=="string")throw Error("Missing order reference");
      setOrderId(r.order_id);setPayer("");setPhone("");
      void qc.invalidateQueries({queryKey:["pickup-transport-quotes",userId]});
      // Do not use the regular payment callback: it clears the entire cart.
      await router.navigate({to:"/orders/$id",params:{id:r.order_id}});
    }catch{
      // An interrupted server response is not proof that payment failed.
      setUncertain(true);setPayer("");setPhone("");
      await onRefresh().catch(()=>undefined);
    }finally{lock.current=false;setBusy(false);}
  }
  return <form className="space-y-3 rounded-xl border border-border p-3" onSubmit={pay}>
    <div className="flex items-center gap-2 font-bold"><Smartphone size={20} className="text-primary"/> Pay with Mobile Money</div>
    <p className="text-xs text-muted-foreground">This creates a separate partner pickup order. No store credit, coupons or pay on delivery. Your shopping cart will not be cleared.</p>
    <fieldset disabled={disabled||busy||uncertain||!!orderId} className="min-w-0 space-y-3">
      <label className="block text-xs font-semibold">Collection contact name<input className={field} required maxLength={100} autoComplete="name" value={name} onChange={e=>setName(e.target.value)}/></label>
      <label className="block text-xs font-semibold">Collection contact phone<input className={field} type="tel" required maxLength={20} autoComplete="tel" value={phone} onChange={e=>setPhone(e.target.value)}/></label>
      <label className="block text-xs font-semibold">Mobile Money network<select className={field} value={channel} onChange={e=>setChannel(e.target.value as Network)}><option value="MTN">MTN MoMo</option><option value="TELECEL">Telecel Cash</option><option value="AT">AT Money</option></select></label>
      <label className="block text-xs font-semibold">Mobile Money number<input className={field} type="tel" required maxLength={20} autoComplete="off" value={payer} onChange={e=>setPayer(e.target.value)}/></label>
      <Button type="submit" className="min-h-12 w-full whitespace-normal" disabled={!valid||disabled||busy}>{busy?<Loader2 size={17} className="animate-spin"/>:<ShieldCheck size={17}/>} {busy?"Preparing payment…":"Pay "+feeText(total)}</Button>
    </fieldset>
    <p className="text-xs text-muted-foreground">Approve the exact amount on your phone. Kivora will never ask for your Mobile Money PIN.</p>
    {orderId&&<Link className="block text-sm font-semibold text-primary" to="/orders/$id" params={{id:orderId}}>Open your prepared order</Link>}
    {uncertain&&<div role="alert" className="rounded-xl bg-muted p-3 text-sm">Payment initiation could not be confirmed. Check My Orders and the quotation before trying again. Do not start a second payment. <Link to="/orders" className="mt-2 block font-semibold text-primary">View My Orders</Link></div>}
  </form>;
}

type Recovery={partner:boolean;amount?:number;payment_status?:string;order_status?:string;request_reserved?:boolean;requires_review?:boolean;otp_available?:boolean;otp_attempts_remaining?:number};
export function PartnerPickupPaymentRecovery({orderId,userId,onOrderChange}:{orderId:string;userId:string;onOrderChange:()=>void}){
  const qc=useQueryClient();const submitOtp=useServerFn(submitPartnerPickupOtp);const check=useServerFn(checkMoolrePayment);
  const [otp,setOtp]=useState("");const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");const [notice,setNotice]=useState(false);const lock=useRef(false);
  const q=useQuery({queryKey:["pickup-payment-workspace",userId,orderId],queryFn:async()=>{
    const r=await pickupDb.rpc("pickup_customer_payment_workspace",{_order_id:orderId});
    if(r.error)throw r.error;
    if(typeof r.data?.partner!=="boolean")throw Error("Invalid payment workspace");
    return r.data as Recovery;
  },refetchInterval:10000,refetchOnWindowFocus:"always",retry:false});
  async function run(kind:"otp"|"check"){
    if(lock.current||!q.isSuccess||!q.data.partner||!q.data.request_reserved)return;
    if(kind==="otp"&&(!q.data.otp_available||q.isFetching||! /^[0-9]{4,10}$/.test(otp)))return;
    lock.current=true;setBusy(true);setNotice(false);setMessage("");
    try{
      if(kind==="otp"){
        const r=await submitOtp({data:{order_id:orderId,otp}});
        setMessage(r.stage==="otp_required"?"The provider requires another verification code. Check your SMS and remaining attempts.":r.stage==="prompt"?"Approve the payment on your phone, then check payment status.":r.stage==="paid"?"Payment is recorded. Refresh your order.":"Payment needs verification. Do not submit another payment.");
      }else{
        const r=await check({data:{order_id:orderId}});
        setMessage(r.status==="paid"?"Payment confirmed. Your assigned parcel is being prepared.":r.status==="pending"?"No final confirmation yet. Check your phone and payment status again later.":"Payment needs support review before another attempt.");
        setNotice(r.status==="paid");
      }
    }catch{setMessage("Unable to confirm this payment action. Check status before attempting anything again.");}
    finally{setOtp("");await q.refetch().catch(()=>undefined);onOrderChange();void qc.invalidateQueries({queryKey:["pickup-customer-collection",userId,orderId]});setBusy(false);lock.current=false;}
  }
  if(q.isPending)return null;
  if(q.isError)return <div className="mt-4 rounded-xl border border-border p-3 text-sm">Payment details unavailable. <button type="button" className="font-semibold text-primary" onClick={()=>void q.refetch()}>Retry</button></div>;
  if(!q.data.partner)return null;
  const p=q.data;const paid=p.payment_status==="paid"&&p.order_status!=="cancelled"&&!p.requires_review;
  return <section className="mt-4 min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4">
    <div className="flex items-start gap-3">{paid?<CheckCircle2 className="shrink-0 text-success" size={26}/>:<ShieldCheck className="shrink-0 text-primary" size={26}/>}<div><h2 className="font-bold">{paid?"Partner payment confirmed":"Partner pickup payment"}</h2><p className="text-sm font-semibold">{feeText(p.amount??0)}</p></div></div>
    {paid?<p className="text-sm text-muted-foreground">Track your assigned parcel below.</p>:<>
      <p className="text-sm text-muted-foreground">{p.requires_review||p.order_status==="cancelled"?"This order requires support review. Do not pay again.":p.otp_available?"Enter only the Moolre SMS verification code for the original Mobile Money request.":p.request_reserved?"Check your phone for the approval prompt. A reserved request does not prove payment was sent or received.":"No payment request is reserved. Return to your quotation or contact support; do not create a duplicate order."}</p>
      {p.otp_available&&!p.requires_review&&<form onSubmit={e=>{e.preventDefault();void run("otp")}} className="space-y-2"><label className="block text-xs font-semibold">Moolre SMS verification code<input className={field} type="password" inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={otp} disabled={busy} onChange={e=>setOtp(e.target.value.replace(/[^0-9]/g,""))}/></label><p className="text-xs text-muted-foreground">{p.otp_attempts_remaining??0} attempts remaining. Never enter your Mobile Money PIN here.</p><Button type="submit" disabled={busy||q.isFetching||otp.length<4}>{busy?"Checking…":"Verify code"}</Button></form>}
      {p.request_reserved&&<Button type="button" variant="outline" disabled={busy} onClick={()=>void run("check")}>{busy?<Loader2 size={16} className="animate-spin"/>:null} Check payment status</Button>}
      <p className="flex items-start gap-2 text-xs text-muted-foreground"><AlertCircle size={15} className="shrink-0"/> Do not make another payment for this order until its status is resolved.</p>
    </>}
    {message&&<p role="status" className={"rounded-xl bg-muted p-3 text-sm "+(notice?"font-semibold text-success":"")}>{message}</p>}
  </section>;
}
