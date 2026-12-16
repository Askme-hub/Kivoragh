export type Network="MTN"|"TELECEL"|"AT";
export type NativeQuote={address_id:string;address_updated_at:string;method:"door"|"pickup";pickup_station:string|null;items:{product_id:string;qty:number;price:number}[];expected_total:number};
export type Attempt={id:string;state:"preparing"|"collecting"|"otp"|"otp_submitting"|"prompt"|"review"|"paid"|"failed"|"aborted";amount:number;channel:Network;otp_remaining:number;order_id:string|null};
export type Availability={ready:boolean;enabled:boolean;phone:string|null;attempt:Attempt|null};
export type VerifiedQuote={total:number;shipping:number;date:string|null};
const ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const states=["preparing","collecting","otp","otp_submitting","prompt","review","paid","failed","aborted"];
const networks=["MTN","TELECEL","AT"];
export function isMoney(n:unknown):n is number{return typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=1000000000&&Math.abs(n*100-Math.round(n*100))<0.00001;}
export function parseAttempt(value:unknown):Attempt{
  const a=value as Partial<Attempt>|null;
  if(!a||typeof a.id!=="string"||!ID.test(a.id)||!states.includes(a.state??"")||!networks.includes(a.channel??"")||!isMoney(a.amount)||a.amount===0||typeof a.otp_remaining!=="number"||!Number.isInteger(a.otp_remaining)||a.otp_remaining<0||a.otp_remaining>3||!(a.order_id===null||a.order_id===a.id)||(["paid","failed"].includes(a.state??"")?a.order_id!==a.id:a.order_id!==null))throw Error("Payment status could not be verified.");
  return a as Attempt;
}
export function parseAvailability(value:unknown):Availability{
  const a=value as Partial<Availability>|null;
  if(!a||typeof a.ready!=="boolean"||typeof a.enabled!=="boolean"||a.enabled&&!a.ready||!(a.phone===null||typeof a.phone==="string"&&/^233[235]\d{8}$/.test(a.phone)))throw Error("Payment service unavailable.");
  return {ready:a.ready,enabled:a.enabled,phone:a.phone,attempt:a.attempt===null?null:parseAttempt(a.attempt)};
}
export function parseQuote(value:unknown,expected:number):VerifiedQuote{
  const q=value as Partial<VerifiedQuote>|null;
  if(!q||!isMoney(q.total)||!isMoney(q.shipping)||q.shipping>q.total||Math.round(q.total*100)!==Math.round(expected*100)||!(q.date===null||typeof q.date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(q.date)&&Number.isFinite(Date.parse(q.date))))throw Error("The total changed. Return to delivery and review again.");
  return q as VerifiedQuote;
}
export function quoteKey(q:NativeQuote|null){return q?JSON.stringify({...q,items:[...q.items].sort((a,b)=>a.product_id.localeCompare(b.product_id))}):"";}
export function isTerminal(a:Attempt){return ["paid","failed","aborted"].includes(a.state);}
