import {isMatchingMoolrePayment} from "./moolre-verification";
export type ReviewEventKind="provider_failed"|"provider_paid"|"provider_unresolved"|"support_evidence"|"provider_support_closed";
export type ReviewEvent={id:string;kind:ReviewEventKind;evidence_reference:string|null;note:string;actor_id:string;created_at:string};
export type PaymentReview={order_id:string;order_number:string;created_at:string;payment_status:string;reference:string;amount:number;support_closed:boolean;events:ReviewEvent[]};
export function ordinaryMoolreReference(orderId:string,ref:string){
  const prefix="KV-"+orderId.replace(/-/g,"").slice(0,12)+"-";
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(orderId)&&ref.startsWith(prefix)&&/^\d+$/.test(ref.slice(prefix.length));
}
export function classifyOrdinaryStatus(status:{txstatus?:unknown;externalref?:unknown;amount?:unknown},reference:string,amount:number):"provider_failed"|"provider_paid"|"provider_unresolved"{
  if(isMatchingMoolrePayment(status,{reference,amountGhs:amount}))return "provider_paid";
  const received=typeof status.amount==="number"?status.amount:NaN;
  if(status.txstatus===2&&status.externalref===reference&&Number.isFinite(received)&&Number.isFinite(amount)&&amount>0&&Math.round(received*100)===Math.round(amount*100))return "provider_failed";
  return "provider_unresolved";
}
