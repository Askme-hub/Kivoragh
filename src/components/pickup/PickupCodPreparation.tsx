import { useRef,useState,type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { pickupDb,pickupError,feeText } from "./ApprovedStationTools";

type Item={product_id:string;name:string;qty:number;price:number};
type Estimate={eligible:boolean;checkout_enabled:false;reason?:string;mode?:string;total?:number;upfront?:number;due_at_station?:number;cod_fee?:number};
export type CodPlan={plan_id:string;status:"prepared"|"cancelled"|"expired";mode:string;total:number;upfront:number;due_at_station:number;cod_fee:number;expires_at:string;phone_last4:string;checkout_enabled:false;payment_authorized:false};
export type CodPlanWorkspace={preparation_enabled:boolean;checkout_enabled:false;plan:CodPlan|null};
const reasons:Record<string,string>={disabled:"COD eligibility is disabled.",already_ordered:"An order already exists for this quotation.",prepaid_only:"This partnership currently requires prepaid payment.",phone_verification_required:"Verify this phone number through Kivora's SMS verification first. Recently shared numbers are not eligible.",unresolved_order:"Resolve outstanding COD orders or disputes before using COD.",seller_limit:"This order exceeds the seller's COD limit.",first_time_limit:"This order exceeds the first-time customer limit or that limit is not configured.",trusted_customer_required:"This seller requires a verified paid pickup collection history."};
const field="mt-1 min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm";
function Breakdown({value}:{value:{total?:number;upfront?:number;due_at_station?:number;cod_fee?:number}}){
 return <dl className="space-y-2 text-sm"><div className="flex justify-between gap-2"><dt>COD service fee</dt><dd>{feeText(Number(value.cod_fee??0))}</dd></div><div className="flex justify-between gap-2 font-bold"><dt>Total</dt><dd>{feeText(Number(value.total??0))}</dd></div><div className="flex justify-between gap-2"><dt>Planned upfront transport payment</dt><dd>{feeText(Number(value.upfront??0))}</dd></div><div className="flex justify-between gap-2"><dt>Planned payment at station</dt><dd>{feeText(Number(value.due_at_station??0))}</dd></div></dl>;
}
export function PickupCodPreparation({quoteId,items,workspace,onRefresh}:{quoteId:string;items:Item[];workspace:CodPlanWorkspace;onRefresh:()=>Promise<unknown>}){
 const [phone,setPhone]=useState("");const [estimate,setEstimate]=useState<Estimate|null>(null);
 const [error,setError]=useState("");const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");const lock=useRef(false);
 const plan=workspace.plan;
 async function review(e:FormEvent){
  e.preventDefault();if(lock.current||!workspace.preparation_enabled||phone.trim().length<9||plan)return;
  lock.current=true;setBusy(true);setError("");setMessage("");setEstimate(null);
  try{const r=await pickupDb.rpc("pickup_cod_eligibility",{_quote_id:quoteId,_phone:phone.trim()});if(r.error)throw r.error;
   if(typeof r.data?.eligible!=="boolean"||r.data.checkout_enabled!==false)throw Error("Invalid COD eligibility response");
   if(r.data.eligible&&(!r.data.mode||![r.data.total,r.data.upfront,r.data.due_at_station,r.data.cod_fee].every(v=>Number.isFinite(Number(v)))))throw Error("Invalid payment split");
   setEstimate(r.data as Estimate);
  }catch(e){setError(pickupError(e));}finally{setBusy(false);lock.current=false;}
 }
 async function prepare(){
  if(lock.current||!workspace.preparation_enabled||plan||!estimate?.eligible||!estimate.mode)return;
  if(!window.confirm("Reserve this COD payment plan for up to 15 minutes? This is not an order and no payment will be requested."))return;
  lock.current=true;setBusy(true);setError("");setMessage("");
  try{const r=await pickupDb.rpc("pickup_prepare_cod_plan",{_quote_id:quoteId,_phone:phone.trim(),_expected_mode:estimate.mode,_expected_total:Number(estimate.total),_expected_upfront:Number(estimate.upfront),_expected_items:items.map(i=>({product_id:i.product_id,qty:i.qty,price:Number(i.price)}))});
   if(r.error)throw r.error;if(typeof r.data?.plan_id!=="string"||r.data.payment_authorized!==false)throw Error("Preparation not confirmed");
   setMessage("Preparation saved. No order or payment has been created.");setPhone("");setEstimate(null);
  }catch(e){setError(pickupError(e)+". Refresh the quotation before trying again.");}
  finally{await onRefresh().catch(()=>undefined);setBusy(false);lock.current=false;}
 }
 async function cancel(){
  if(lock.current||plan?.status!=="prepared"||!window.confirm("Cancel COD preparation? No funds have been collected."))return;
  lock.current=true;setBusy(true);setError("");setMessage("");
  try{const r=await pickupDb.rpc("pickup_cancel_cod_plan",{_quote_id:quoteId});if(r.error)throw r.error;
   if(r.data!=="cancelled"&&r.data!=="expired")throw Error("Cancellation not confirmed");
   setMessage("COD preparation closed.");setEstimate(null);setPhone("");
  }catch(e){setError(pickupError(e));}finally{await onRefresh().catch(()=>undefined);setBusy(false);lock.current=false;}
 }
 if(!workspace.preparation_enabled&&!plan)return null;
 return <section className="min-w-0 space-y-3 rounded-xl border border-border bg-muted/30 p-3">
 <h4 className="font-bold">Cash on delivery preparation</h4><p className="text-xs text-muted-foreground">Preparation only. COD checkout, upfront payments and station collection are not enabled. No stock is reserved.</p>
 {plan?<><p className="text-sm font-semibold capitalize">{plan.status}</p><Breakdown value={plan}/><p className="text-xs text-muted-foreground">Verified phone ending {plan.phone_last4} · Expires {new Date(plan.expires_at).toLocaleString("en-GH")}</p>{plan.status==="prepared"?<Button type="button" variant="outline" disabled={busy} onClick={()=>void cancel()}>Cancel preparation</Button>:<p className="text-xs text-muted-foreground">Request a fresh quotation to prepare COD again.</p>}</>:workspace.preparation_enabled&&<>
 <form className="space-y-2" onSubmit={review}><label className="block text-xs font-semibold">Recently SMS-verified Ghana phone<input type="tel" className={field} required maxLength={20} value={phone} disabled={busy} onChange={e=>{setPhone(e.target.value);setEstimate(null);setError("");}}/></label><Button type="submit" variant="outline" disabled={busy||phone.trim().length<9}>Check eligibility and split</Button></form>
 {estimate&&(estimate.eligible?<><Breakdown value={estimate}/><Button type="button" disabled={busy||!items.length} onClick={()=>void prepare()}>Prepare COD plan</Button></>:<p role="status" className="text-sm">{reasons[estimate.reason??""]??"COD is not available for this quotation."}</p>)}
 </>}
 {message&&<p role="status" className="text-sm">{message}</p>}{error&&<p role="alert" className="break-words text-sm text-destructive">{error}</p>}
 </section>;
}
