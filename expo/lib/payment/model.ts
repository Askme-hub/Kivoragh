export type Network="MTN"|"TELECEL"|"AT";
export type NativeQuote={address_id:string;address_updated_at:string;method:"door"|"pickup";pickup_station:string|null;items:{product_id:string;qty:number;price:number}[];expected_total:number};
export type Attempt={id:string;state:"preparing"|"collecting"|"otp"|"otp_submitting"|"prompt"|"review"|"paid"|"failed"|"aborted";amount:number;channel:Network;otp_remaining:number;order_id:string|null};
export type CollectionReceipt={order_id:string;order_number:string;amount:number};
export type CollectionAvailability={ready:boolean;enabled:boolean;limit:number|null;receipt:CollectionReceipt|null};
export type Availability={collection?:CollectionAvailability;ready:boolean;enabled:boolean;phone:string|null;attempt:Attempt|null;pilot_limit:number|null};
export type CodPreview={status:"precheck_passed"|"unavailable";reason:string};
export type VerifiedQuote={total:number;shipping:number;date:string|null;cod?:CodPreview};
const ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const states=["preparing","collecting","otp","otp_submitting","prompt","review","paid","failed","aborted"];
const networks=["MTN","TELECEL","AT"];
export function isMoney(n:unknown):n is number{return typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=1000000000&&Math.abs(n*100-Math.round(n*100))<0.00001;}
export function parseAttempt(value:unknown):Attempt{
  const a=value as Partial<Attempt>|null;
  if(!a||typeof a.id!=="string"||!ID.test(a.id)||!states.includes(a.state??"")||!networks.includes(a.channel??"")||!isMoney(a.amount)||a.amount===0||typeof a.otp_remaining!=="number"||!Number.isInteger(a.otp_remaining)||a.otp_remaining<0||a.otp_remaining>3||!(a.order_id===null||a.order_id===a.id)||(["paid","failed"].includes(a.state??"")?a.order_id!==a.id:a.order_id!==null))throw Error("Payment status could not be verified.");
  return a as Attempt;
}
export function parseCollectionReceipt(value:unknown):CollectionReceipt{
  const r=value as Partial<CollectionReceipt>|null;
  if(!r||typeof r.order_id!=="string"||!ID.test(r.order_id)||typeof r.order_number!=="string"||!r.order_number||r.order_number.length>80||!isMoney(r.amount)||r.amount<=0||r.amount>100)throw Error("Collection receipt could not be verified.");
  return {order_id:r.order_id,order_number:r.order_number,amount:r.amount};
}
export function parseCollectionAvailability(value:unknown):CollectionAvailability{
  if(value===undefined)return {ready:false,enabled:false,limit:null,receipt:null};
  const c=value as Partial<CollectionAvailability>|null;
  if(!c||typeof c.ready!=="boolean"||typeof c.enabled!=="boolean"||c.enabled&&!c.ready)throw Error("Collection service unavailable.");
  const limit=isMoney(c.limit)&&c.limit>0&&c.limit<=100?c.limit:null;
  const receipt=c.receipt===null?null:parseCollectionReceipt(c.receipt);
  return {ready:c.ready,enabled:c.enabled&&limit!==null&&!receipt,limit,receipt};
}
export function parseAvailability(value:unknown):Availability{
  const a=value as Partial<Availability>|null;
  if(!a||typeof a.ready!=="boolean"||typeof a.enabled!=="boolean"||a.enabled&&!a.ready||!(a.phone===null||typeof a.phone==="string"&&/^233[235]\d{8}$/.test(a.phone)))throw Error("Payment service unavailable.");
  const limit=isMoney(a.pilot_limit)&&a.pilot_limit>0&&a.pilot_limit<=100?a.pilot_limit:null;
  // An older server (without the owner-only limit) must never enable a new app payment.
  return {ready:a.ready,enabled:a.enabled&&limit!==null,phone:a.phone,attempt:a.attempt===null?null:parseAttempt(a.attempt),pilot_limit:limit,collection:parseCollectionAvailability(a.collection)};
}
export function parseQuote(value:unknown,expected:number):VerifiedQuote{
  const q=value as Partial<VerifiedQuote>|null;
  if(!q||!isMoney(q.total)||!isMoney(q.shipping)||q.shipping>q.total||Math.round(q.total*100)!==Math.round(expected*100)||!(q.date===null||typeof q.date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(q.date)&&Number.isFinite(Date.parse(q.date))))throw Error("The total changed. Return to delivery and review again.");
  const cod=q.cod;
  if(cod!==undefined&&(!cod||!["precheck_passed","unavailable"].includes(cod.status)||typeof cod.reason!=="string"||cod.reason.length<1||cod.reason.length>250))throw Error("Order policy could not be verified.");
  return q as VerifiedQuote;
}
export function quoteKey(q:NativeQuote|null){return q?JSON.stringify({...q,items:[...q.items].sort((a,b)=>a.product_id.localeCompare(b.product_id))}):"";}
export function isTerminal(a:Attempt){return ["paid","failed","aborted"].includes(a.state);}
