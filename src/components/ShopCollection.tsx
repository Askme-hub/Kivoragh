import {useState,useRef} from "react";
import {supabase} from "@/integrations/supabase/client";
import {formatGHC} from "@/lib/store";
import {toast} from "sonner";

export function CustomerShopCollection({orderId,total}:{orderId:string;total:number}){
  const [code,setCode]=useState<{collection_code:string;expires_at:string}|null>(null);
  const [busy,setBusy]=useState(false);const lock=useRef(false);
  async function issue(){
    if(lock.current||!confirm("Confirm you have received your products and paid "+formatGHC(total)+" directly to the seller."))return;
    lock.current=true;setBusy(true);
    try{
      const {data,error}=await (supabase as any).rpc("shop_issue_collection_code",{_order_id:orderId,_confirmed_amount:total});
      if(error||!data?.success||!/^\d{6}$/.test(data.collection_code)||!Number.isFinite(Date.parse(data.expires_at)))throw Error(error?.message??"Could not generate collection code");
      setCode(data);
    }catch(e:any){toast.error(e.message??"Unable to generate code");}finally{lock.current=false;setBusy(false);}
  }
  return <section className="space-y-3 rounded-xl border border-border bg-card p-4"><h2 className="text-lg font-bold">Pay on Collection</h2><p className="text-sm">Pay {formatGHC(total)} directly to the seller at the shop. Generate your code only after inspecting the products and paying. Never share the code beforehand.</p>{code&&<div className="rounded-lg bg-muted p-4 text-center"><p className="text-3xl font-bold tracking-widest">{code.collection_code}</p><p className="mt-2 text-xs">Expires {new Date(code.expires_at).toLocaleTimeString("en-GH",{timeZone:"Africa/Accra",hour:"2-digit",minute:"2-digit"})} Ghana time</p></div>}<button type="button" disabled={busy} onClick={()=>void issue()} className="min-h-12 w-full rounded-lg bg-primary font-bold text-primary-foreground disabled:opacity-50">{busy?"Generating…":code?"Generate a new code":"Confirm payment and generate code"}</button></section>;
}

export function SellerShopCollection({orderId,total,onComplete}:{orderId:string;total:number;onComplete:()=>void}){
 const [code,setCode]=useState(""),[amount,setAmount]=useState(String(total)),[channel,setChannel]=useState("cash"),[busy,setBusy]=useState(false);const lock=useRef(false);
 async function complete(){
   if(lock.current||!/^\d{6}$/.test(code)||!amount.trim()||Number(amount)!==total||!confirm("Confirm you received "+formatGHC(total)+" and handed the products to the customer."))return;
   lock.current=true;setBusy(true);
   try{const {data,error}=await(supabase as any).rpc("shop_confirm_collection",{_order_id:orderId,_code:code,_amount_received:Number(amount),_payment_channel:channel});
   if(error)throw error;if(!data?.success)throw Error(data?.reason==="incorrect_code"?"Incorrect code. Attempts remaining: "+data.attempts_remaining:"Collection code unavailable. Ask the customer to generate a new one.");
   toast.success("Collection completed");setCode("");onComplete();
   }catch(e:any){toast.error(e.message??"Unable to confirm collection");}finally{lock.current=false;setBusy(false);}
 }
 return <section className="space-y-3 rounded-xl border border-border bg-card p-4"><h2 className="text-lg font-bold">Confirm shop collection</h2><p className="text-sm">Amount due: {formatGHC(total)}. Verify the cash or direct Mobile Money payment yourself before completing the handover.</p><label className="block text-sm">Amount received (GH₵)<input type="number" step="0.01" min="0" value={amount} onChange={e=>setAmount(e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background p-2"/></label><label className="block text-sm">Payment method<select value={channel} onChange={e=>setChannel(e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background p-2"><option value="cash">Cash</option><option value="direct_momo">Direct Mobile Money</option></select></label><label className="block text-sm">Customer collection code<input inputMode="numeric" autoComplete="off" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,""))} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background p-2"/></label><button type="button" disabled={busy||!/^\d{6}$/.test(code)||Number(amount)!==total} onClick={()=>void complete()} className="min-h-12 w-full rounded-lg bg-primary font-bold text-primary-foreground disabled:opacity-50">{busy?"Confirming…":"Complete collection"}</button></section>;
}
