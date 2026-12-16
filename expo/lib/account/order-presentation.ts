type OrderState={status:string;payment_status?:string|null;refund_status?:string|null};
export function orderClosed(order:OrderState){
  return ["cancelled","returned","refunded"].includes(order.status)||order.refund_status==="refunded";
}
export function customerOrderStatus(order:OrderState,display=order.status){
  if(order.refund_status==="refunded")return "refunded";
  if(order.status==="cancelled")return order.payment_status==="failed"?"cancelled_payment_failed":"cancelled";
  return display;
}
const labels:Record<string,string>={pending_payment:"Awaiting payment",placed:"Order placed",processing:"Processing",pending_confirmation:"Pending confirmation",waiting_to_be_shipped:"Waiting to be shipped",shipped:"Shipped",available_for_pickup:"Available for pickup",delivered:"Delivered",cancelled:"Cancelled",cancelled_payment_failed:"Cancelled - payment unsuccessful",returned:"Returned",refunded:"Refunded",accepted:"Accepted",preparing:"Preparing",ready_for_pickup:"Ready for pickup",out_for_delivery:"Out for delivery",completed:"Completed"};
export function orderStatusLabel(status:string){return labels[status]??status.replaceAll("_"," ");}
export function orderStatusTone(status:string){return ["delivered","completed"].includes(status)?"success":["cancelled","cancelled_payment_failed","returned","refunded"].includes(status)?"closed":"progress";}
export function orderDate(value?:string|null){
  if(!value)return null;
  const d=new Date(value);
  return Number.isFinite(d.getTime())?d.toLocaleDateString("en-GB",{day:"2-digit",month:"2-digit",year:"numeric",timeZone:"Africa/Accra"}).replaceAll("/","-"):null;
}
export function orderMoney(value:number){return "GH₵ "+value.toLocaleString("en-GH",{minimumFractionDigits:Number.isInteger(value)?0:2,maximumFractionDigits:2}).replaceAll(","," ");}
export function recordedStatusDate(status:string,order:{created_at:string;cancelled_at?:string|null;refunded_at?:string|null;order_status_history?:{status:string;created_at:string}[]|null}){
  if(status==="refunded"&&order.refunded_at)return order.refunded_at;
  if(["cancelled","cancelled_payment_failed"].includes(status)&&order.cancelled_at)return order.cancelled_at;
  const key=status==="cancelled_payment_failed"?"cancelled":status;
  const found=(order.order_status_history??[]).filter(h=>h.status===key).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at))[0]?.created_at;
  return found??(key==="placed"?order.created_at:null);
}

