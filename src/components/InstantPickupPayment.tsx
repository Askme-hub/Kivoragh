import {useShop} from "@/lib/store";
import {matchingPurchasedIds} from "@/lib/instant-cart-reconcile";
import {useEffect,useRef,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {Link} from "@tanstack/react-router";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {getInstantPaymentUi,prepareInstantPickupGroup,recoverInstantPickupGroup,getVerifiedInstantPurchase} from "@/lib/instant-pickup-checkout.functions";
import {startGroupedMoolrePayment,submitGroupedMoolreOtp,checkGroupedMoolrePayment} from "@/lib/grouped-payment.functions";
import {supabase} from "@/integrations/supabase/client";
type Shop={seller_id:string;quote_id:string;items:{product_id:string;qty:number}[]};
const money=(n:number)=>"GH₵ "+n.toFixed(2);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const keyFor=(id:string)=>"kivora-instant-pending:"+id;
async function authHeaders(id:string){const r=await supabase.auth.getSession();const s=r.data.session;if(r.error||!s||s.user.id!==id)throw Error("Sign in again");return {Authorization:"Bearer "+s.access_token};}
export function useInstantCheckoutStatus(accountId:string|null|undefined){
 const workspace=useServerFn(getInstantPaymentUi);
 return useQuery({queryKey:["instant-payment-ui",accountId,null],enabled:!!accountId,retry:false,refetchInterval:15000,queryFn:async()=>workspace({data:{group_id:null},headers:await authHeaders(accountId!)})});
}
export function InstantGroupPreparation({accountId,addressId,shops,total,expiresAt,disabled,contact}:{accountId:string;addressId:string;shops:Shop[];total:number;expiresAt:string;disabled:boolean;contact?:{name:string;phone:string}}){
 const prepare=useServerFn(prepareInstantPickupGroup),recover=useServerFn(recoverInstantPickupGroup),workspace=useServerFn(getInstantPaymentUi),qc=useQueryClient();
 const [name,setName]=useState(contact?.name??""),[phone,setPhone]=useState(contact?.phone??""),[editContact,setEditContact]=useState(!contact?.name||!contact?.phone),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[saved,setSaved]=useState(""),[storageReady,setStorageReady]=useState(false),[group,setGroup]=useState("");
 const lock=useRef(false);
 useEffect(()=>{try{const k=localStorage.getItem(keyFor(accountId));if(k&&!uuid.test(k))throw Error();setSaved(k??"");setStorageReady(true);}catch{setStorageReady(false);}},[accountId]);
 const q=useQuery({queryKey:["instant-payment-ui",accountId,null],retry:false,refetchInterval:15000,queryFn:async()=>workspace({data:{group_id:null},headers:await authHeaders(accountId)})});
 async function act(recoveryOnly:boolean){
 if(lock.current||!storageReady)return;
 if(!recoveryOnly&&(disabled||!q.isSuccess||q.isFetching||!q.data.enabled||q.data.found||Date.parse(expiresAt)<=Date.now()||name.trim().length<2||phone.trim().length<9))return;

 lock.current=true;setBusy(true);setMessage("");
 try{
 let k=localStorage.getItem(keyFor(accountId));
 if(k&&!uuid.test(k))throw Error("Recovery key invalid");
 if(k){const r=await recover({data:{request_key:k},headers:await authHeaders(accountId)});if(r.found){setGroup(r.group_id);setMessage("Original checkout recovered.");return;}if(recoveryOnly){setMessage("No committed checkout found. You can retry with the same request key and original details when available.");return;}}
 if(recoveryOnly)return;
 if(!k){k=crypto.randomUUID();localStorage.setItem(keyFor(accountId),k);setSaved(k);}
 const r=await prepare({data:{request_key:k,address_id:addressId,shops:shops.map(s=>({...s,quote_id:s.quote_id.replace(/^instant:/,"")})),delivery_name:name,delivery_phone:phone,expected_total:total},headers:await authHeaders(accountId)});
 setGroup(r.group_id);setMessage("Checkout prepared. Continue to payment.");
 }catch{setMessage("We could not prepare your order. Check your total and try again. We will check for an existing order first.");}
 finally{lock.current=false;setBusy(false);void qc.invalidateQueries({queryKey:["instant-payment-ui",accountId]});}
 }
 const existing=group||(q.isSuccess&&q.data.found?q.data.group_id:"");
 if(existing)return <p role="status" className="rounded-lg bg-muted p-3 text-sm">Your order is ready. Use Manage existing order above to continue.</p>;
 return <div className="space-y-3 rounded-xl border border-border p-3"><h3 className="font-bold">Collection details</h3>{q.isSuccess&&q.data.enabled&&storageReady?<>{editContact?<><label className="block text-sm">Name<Input value={name} onChange={e=>setName(e.target.value)} maxLength={100} disabled={busy}/></label><label className="block text-sm">Phone<Input value={phone} onChange={e=>setPhone(e.target.value)} inputMode="tel" maxLength={20} disabled={busy}/></label></>:<div className="flex items-start justify-between gap-3 text-sm"><div><p className="font-semibold">{name}</p><p className="text-muted-foreground">{phone}</p></div><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={()=>setEditContact(true)}>Edit</Button></div>}<Button type="button" className="w-full min-h-11" disabled={busy||disabled||q.isFetching||name.trim().length<2||phone.trim().length<9||Date.parse(expiresAt)<=Date.now()} onClick={()=>act(false)}>{busy?"Please wait…":"Continue to payment · "+money(total)}</Button></>:<p className="text-sm text-muted-foreground">{q.isError?"Payment availability could not be verified.":q.isPending?"Checking payment availability…":"Instant payment is not open yet."}</p>}{message&&<p role="status" className="text-sm">{message}</p>}{message&&saved&&<Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={()=>act(true)}>Find previous order</Button>}</div>;
}
export function InstantMasterPayment({accountId,groupId,onChanged}:{accountId:string;groupId:string;onChanged?:()=>void}){
 const workspace=useServerFn(getInstantPaymentUi),start=useServerFn(startGroupedMoolrePayment),submit=useServerFn(submitGroupedMoolreOtp),check=useServerFn(checkGroupedMoolrePayment),recover=useServerFn(recoverInstantPickupGroup);
 const [missingReference,setMissingReference]=useState("");
 const [network,setNetwork]=useState<"MTN"|"TELECEL"|"AT">("MTN"),[payer,setPayer]=useState(""),[otp,setOtp]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 const q=useQuery({queryKey:["instant-payment-ui",accountId,groupId],retry:false,refetchInterval:10000,queryFn:async()=>workspace({data:{group_id:groupId},headers:await authHeaders(accountId)})});
 const r=q.isSuccess&&q.data.found?q.data:null;
 const cancelStatus=useQuery({queryKey:["instant-cancel-request",accountId,groupId],enabled:!!r?.reserved&&r.payment_status!=="paid"&&r.payment_status!=="cancelled",retry:false,refetchInterval:15000,queryFn:async()=>{await authHeaders(accountId);const v=await(supabase as any).rpc("pickup_instant_cancel_request_status",{_group_id:groupId});if(v.error||typeof v.data?.requested!=="boolean")throw Error("Cancellation status unavailable");return v.data as {requested:boolean};}});
 const cancelRequested=cancelStatus.data?.requested===true;
 const purchase=useServerFn(getVerifiedInstantPurchase);
 const reconciled=useShop(s=>!!s.reconciledInstantGroups?.[accountId+":"+groupId]);
 const qc=useQueryClient();
 async function reconcileCart(){
 if(lock.current||r?.payment_status!=="paid"||reconciled)return;
 lock.current=true;setBusy(true);setMessage("");
 try{
  const v=await purchase({data:{group_id:groupId},headers:await authHeaders(accountId)});
  if(v.group_id!==groupId)throw Error("Purchase mismatch");
  await authHeaders(accountId);
  const ids=matchingPurchasedIds(useShop.getState().cart,v.items);
  if(!ids.length){setMessage("No exact purchased lines found in this cart. Changed and unrelated items were kept.");return;}
  if(!confirm("Remove "+ids.length+" matching purchased product line(s) from this browser's cart? Changed and unrelated items will be kept."))return;
  const n=useShop.getState().reconcileInstantCart(accountId,groupId,v.items);
  setMessage(n+" purchased product line(s) removed. Other cart items were kept.");
 }catch{setMessage("Cart not updated. Your verified order is unchanged; review your cart manually.");}
 finally{lock.current=false;setBusy(false);}
 }
 useEffect(()=>{if(r?.payment_status!=="paid"&&!(r?.payment_status==="cancelled"))return;let active=true;void (async()=>{try{const k=localStorage.getItem(keyFor(accountId));if(!k||!uuid.test(k))return;const v=await recover({data:{request_key:k},headers:await authHeaders(accountId)});if(active&&v.found&&v.group_id===groupId&&localStorage.getItem(keyFor(accountId))===k)localStorage.removeItem(keyFor(accountId));}catch{/* Keep the recovery key when status cannot be independently confirmed. */}})();return()=>{active=false;};},[r?.payment_status,r?.reserved,accountId,groupId,recover]);
 async function act(action:"start"|"otp"|"check"|"cancel"|"request_cancel"){
 if(lock.current||!r||q.isFetching)return;
 if(action==="start"&&(!r.start_allowed||!/^0[0-9]{9}$/.test(payer)))return;
 if(action==="otp"&&(!r.otp_allowed||cancelRequested||!/^\d{4,10}$/.test(otp)))return;
 if(action==="request_cancel"&&(!r.reserved||cancelRequested||r.payment_status==="paid"||r.payment_status==="cancelled"))return;
 if(action==="request_cancel"&&!confirm("Request cancellation of this order? Do not approve any outstanding Mobile Money prompt. Kivora must first confirm the payment result."))return;
 if(action==="check"&&!r.reserved)return;
 if(action==="cancel"&&(r.reserved!==false||r.payment_status!=="awaiting_payment"))return;
 if(action==="cancel"&&!confirm("Cancel the entire unpaid checkout and return its reserved products to stock?"))return;
 if(action==="start"&&!confirm("Request one Mobile Money payment of "+money(r.total!)+"? Approve only the matching prompt."))return;
 lock.current=true;setBusy(true);setMessage("");
 try{const headers=await authHeaders(accountId);
 if(action==="request_cancel"){const v=await(supabase as any).rpc("pickup_request_instant_cancel",{_group_id:groupId});if(v.error||v.data?.requested!==true)throw Error("Cancellation request not confirmed");setMessage("Cancellation requested. Do not approve any payment prompt. We must confirm the original payment before cancelling.");await cancelStatus.refetch();}
 else if(action==="cancel"){await authHeaders(accountId);const v=await(supabase as any).rpc("pickup_cancel_unpaid_instant_group",{_group_id:groupId});if(v.error||!["cancelled","already_cancelled"].includes(v.data?.status)||v.data?.group_id!==groupId)throw Error("Cancellation not confirmed");setMessage("Checkout cancelled. Reserved stock has been returned.");}
 else if(action==="check"){const v=await check({data:{group_id:groupId},headers});setMissingReference(v.status==="not_found"&&"reference" in v&&typeof v.reference==="string"?v.reference:"");setMessage(v.status==="cancelled"?"Order cancelled. Your reserved products have been returned to stock.":v.status==="finalized"?"Payment verified. Refresh your order status.":v.status==="pending"?"Payment is not confirmed yet. Do not pay again.":v.status==="not_found"?"Moolre has no matching transaction yet. Cancellation needs review; do not pay again.":v.status==="failed"?"Moolre confirmed this payment failed. Request order cancellation; do not pay again until the order is closed.":v.status==="disabled"?"Payment status checking is unavailable. Contact support; do not pay again.":"We could not confirm this payment yet. Do not pay again. Contact support if the problem continues.");}
 else{const v=action==="start"?await start({data:{group_id:groupId,network,payer},headers}):await submit({data:{group_id:groupId,otp},headers});setOtp("");setMessage(v.stage==="otp_required"?"Enter the SMS verification code from Moolre.":v.stage==="prompt"?"Approve the Mobile Money prompt on your phone, then check payment.":"Check payment status. Do not submit another payment.");}
 }catch{setOtp("");setMessage(action==="request_cancel"?"Cancellation request could not be confirmed. Please contact support; do not approve or repeat payment.":"We could not confirm the result. Check payment status or contact support. Do not pay again.");}
 finally{await q.refetch();void qc.invalidateQueries({queryKey:["instant-payment-ui",accountId,null]});onChanged?.();lock.current=false;setBusy(false);}
 }
 if(q.isSuccess&&!q.data.found)return null;
 return <section className="space-y-3 rounded-xl border border-border bg-card p-4"><h3 className="font-bold text-lg">Mobile Money payment</h3>{q.isPending?<p>Checking checkout status…</p>:q.isError?<><p role="alert">Unable to verify the checkout. Do not pay again.</p><Button type="button" variant="outline" onClick={()=>q.refetch()}>Refresh status</Button></>:r&&<><p className="text-2xl font-bold">{money(r.total!)}</p><p className="text-sm font-medium">{r.payment_status==="paid"?"Paid":r.payment_status==="cancelled"?"Cancelled":r.otp_allowed?"Verify your phone":r.reserved?"Payment awaiting confirmation":"Amount to pay"}</p>{r.payment_status==="paid"?<><p className="text-sm font-semibold text-primary">Payment confirmed by Kivora.</p><p className="text-xs text-muted-foreground">Remove only matching purchased items. Changed quantities, prices and unrelated products stay in your cart.</p>{!reconciled&&<Button type="button" variant="outline" disabled={busy||q.isFetching} onClick={reconcileCart}>Remove purchased items</Button>}<Link to="/cart" className="block text-sm font-semibold text-primary">Review cart</Link></>:<>{r.start_allowed&&<><div className="grid grid-cols-3 gap-2">{(["MTN","TELECEL","AT"] as const).map(n=><Button key={n} type="button" aria-pressed={network===n} variant={network===n?"default":"outline"} disabled={busy} onClick={()=>setNetwork(n)}>{n==="TELECEL"?"Telecel":n}</Button>)}</div><label className="block text-sm">Mobile Money number<Input value={payer} inputMode="tel" maxLength={10} disabled={busy} onChange={e=>setPayer(e.target.value.replace(/\D/g,""))} placeholder="0240000000"/></label><Button type="button" className="w-full min-h-11" disabled={busy||q.isFetching||!/^0[0-9]{9}$/.test(payer)} onClick={()=>act("start")}>Pay {money(r.total!)}</Button></>}{r.otp_allowed&&!cancelRequested&&<><label className="block text-sm">Moolre SMS verification code<Input type="password" autoComplete="one-time-code" inputMode="numeric" maxLength={10} value={otp} disabled={busy} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))}/></label><Button type="button" disabled={busy||q.isFetching||!/^\d{4,10}$/.test(otp)} onClick={()=>act("otp")}>Submit verification code</Button></>}{r.payment_status==="awaiting_payment"&&r.reserved===false&&<Button type="button" variant="outline" className="w-full" disabled={busy||q.isFetching} onClick={()=>act("cancel")}>Cancel order</Button>}{r.payment_status==="cancelled"&&<><p className="text-sm">Order cancelled. No payment was confirmed.</p><Link to="/cart" className="block text-sm font-semibold text-primary">Return to cart and request fresh quotations</Link></>}{r.reserved&&r.payment_status!=="cancelled"&&(!r.otp_allowed||cancelRequested)&&<div className="space-y-3 rounded-xl bg-muted/50 p-4"><p className="font-semibold">{cancelRequested?"Cancellation requested":r.stage==="prompt"?"Approve on your phone":"Checking your payment"}</p><p className="text-sm text-muted-foreground">{cancelRequested?"Do not approve a payment prompt. Your cancellation is awaiting payment verification.":r.stage==="prompt"?"Approve the matching Mobile Money request, then check the result.":"We have an existing payment request. Check its status before taking any other action."}</p><Button type="button" className="w-full min-h-12" disabled={busy||q.isFetching} onClick={()=>act("check")}>{busy?"Checking…":"Check payment status"}</Button><Link to="/help" className="block text-center text-sm font-medium text-primary">Need help?</Link></div>}{r.reserved&&r.payment_status!=="cancelled"&&r.payment_status!=="paid"&&!cancelRequested&&<Button type="button" variant="outline" className="w-full min-h-11 border-destructive text-destructive" disabled={busy||q.isFetching||cancelStatus.isFetching} onClick={()=>act("request_cancel")}>Request order cancellation</Button>}{cancelRequested&&r.payment_status!=="cancelled"&&<div className="space-y-2 rounded-lg border p-3"><p className="font-semibold text-sm">Cancellation requested — awaiting review</p><p className="text-sm text-muted-foreground">You do not need to pay to cancel. Do not approve any outstanding prompt. You can leave this screen and return to your order later.</p>{missingReference&&<><p className="text-xs text-muted-foreground">Payment reference for Kivora support</p><code className="block break-all text-xs">{missingReference}</code></>}<Link to="/help" className="block text-sm font-semibold text-primary">Contact Kivora support</Link><Link to="/cart" className="block text-sm font-semibold text-primary">Return to cart</Link></div>}{!r.start_allowed&&!r.otp_allowed&&!r.reserved&&<p className="text-xs text-muted-foreground">New payments are not available for this checkout.</p>}<p className="text-xs text-muted-foreground">Approve payments only on your phone. Never share your MoMo PIN.</p></>}</>}{message&&<p role="status" className="rounded-lg bg-muted p-3 text-sm">{message}</p>}{r?.first_order_id&&<Link to="/orders/$id" params={{id:r.first_order_id}} className="block text-center text-sm font-semibold text-primary">View order details</Link>}</section>;
}
export function InstantCheckoutRecovery({accountId}:{accountId:string}){
 const workspace=useServerFn(getInstantPaymentUi),recover=useServerFn(recoverInstantPickupGroup);
 const [key,setKey]=useState(""),[group,setGroup]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{try{const k=localStorage.getItem(keyFor(accountId));if(k&&uuid.test(k))setKey(k);}catch{}},[accountId]);
 const q=useQuery({queryKey:["instant-payment-ui",accountId,null],retry:false,queryFn:async()=>workspace({data:{group_id:null},headers:await authHeaders(accountId)})});
 useEffect(()=>{if(q.isSuccess&&q.data.found&&q.data.group_id)setGroup(q.data.group_id);},[q.isSuccess,q.data?.found,q.data?.group_id]);
 const id=group||(q.isSuccess&&q.data.found?q.data.group_id:"");
 if(id)return <InstantMasterPayment key={accountId+":"+id} accountId={accountId} groupId={id}/>;
 if(!key)return null;
 return <div className="space-y-2 rounded-lg border p-3"><p className="text-sm font-semibold">Recover previous instant checkout</p><Button type="button" variant="outline" disabled={busy} onClick={async()=>{setBusy(true);try{const r=await recover({data:{request_key:key},headers:await authHeaders(accountId)});if(r.found)setGroup(r.group_id);else setMessage("No committed checkout found for the original request.");}catch{setMessage("Recovery unavailable. Contact support before starting a replacement checkout.");}finally{setBusy(false);}}}>Recover checkout</Button>{message&&<p role="status" className="text-xs">{message}</p>}</div>;
}
