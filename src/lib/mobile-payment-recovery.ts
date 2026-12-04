// No provider calls, credentials or database writes in this module.
export function isRecoverableMoolreOrder(order:{payment_reference?:string|null;payment_method?:string|null}){
 return order.payment_method==="online"&&typeof order.payment_reference==="string"&&/^KV-[0-9a-f]{12}-[0-9]{13}$/.test(order.payment_reference);
}
export function recoveryResponse(status:unknown){
 switch(status){
 case "paid": return {status:"paid",message:"Your payment is confirmed."};
 case "failed": return {status:"failed",message:"The provider reports a failed payment. Check the order and your Mobile Money account before attempting another payment."};
 case "review": return {status:"review",message:"This payment needs support review. Do not pay again."};
 default: return {status:"pending",message:"Payment is not confirmed yet. Check again later; do not submit a second payment."};
 }
}
