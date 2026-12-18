// Shared server-side validation for the native checkout boundary.
import {z} from "zod";
const Id=z.string().uuid();
const Money=z.number().finite().min(0).max(1000000000).refine(n=>Math.abs(n*100-Math.round(n*100))<0.00001);
export const Channel=z.enum(["MTN","TELECEL","AT"]);
export const Quote=z.object({
  address_id:Id,address_updated_at:z.string().min(1).max(70),method:z.enum(["door","pickup"]),
  pickup_station:z.string().max(200).nullable(),
  items:z.array(z.object({product_id:Id,qty:z.number().int().min(1).max(99),price:Money}).strict()).min(1).max(100),
  expected_total:Money.refine(n=>n>0),
}).strict();
export const Input=z.discriminatedUnion("action",[
  z.object({action:z.literal("availability")}).strict(),
  z.object({action:z.literal("quote"),quote:Quote}).strict(),
  z.object({action:z.literal("start"),quote:Quote,request_key:Id,channel:Channel}).strict(),
  z.object({action:z.literal("collection_place"),quote:Quote.refine(q=>q.method==="pickup"&&!!q.pickup_station),request_key:Id}).strict(),
  z.object({action:z.literal("collection_acknowledge"),order_id:Id}).strict(),
  z.object({action:z.literal("status"),attempt_id:Id}).strict(),
  z.object({action:z.literal("acknowledge"),attempt_id:Id}).strict(),
  z.object({action:z.literal("otp"),attempt_id:Id,code:z.string().regex(/^\d{4,10}$/)}).strict(),
]);
export type MobileQuote=z.infer<typeof Quote>;
export type MobileInput=z.infer<typeof Input>;
export const terminalStates=["paid","failed","aborted"] as const;
export type AttemptState="preparing"|"collecting"|"otp"|"otp_submitting"|"prompt"|"review"|typeof terminalStates[number];
export function isTerminal(state:string){return terminalStates.some(s=>s===state);}
export function paymentReference(id:string){return "KV-MOB-"+id.replace(/-/g,"");}
export function sameMoney(a:unknown,b:unknown){
  return typeof a==="number"&&typeof b==="number"&&Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&b>=0&&Math.round(a*100)===Math.round(b*100);
}
export function verifiedPhone(phone:unknown,verified:unknown):string|null{
  return typeof phone==="string"&&/^233[235]\d{8}$/.test(phone)&&typeof verified==="string"&&Number.isFinite(Date.parse(verified))?phone:null;
}
export function verifiedFailure(s:{txstatus:number;externalref?:string;amount?:number},ref:string,amount:number){
  return s.txstatus===2&&s.externalref===ref&&sameMoney(s.amount,amount);
}

/** Owner-controlled, finite live pilot. Missing configuration always fails closed. */
export function pilotLimit(config:unknown,user:string,now=Date.now()):number|null{
  if(!config||typeof config!=="object")return null;
  const c=config as Record<string,unknown>;
  const max=typeof c.pilot_max_total==="number"||typeof c.pilot_max_total==="string"&&/^\d+(?:\.\d{1,2})?$/.test(c.pilot_max_total)?Number(c.pilot_max_total):NaN;
  const start=typeof c.pilot_started_at==="string"?Date.parse(c.pilot_started_at):NaN;
  const end=typeof c.pilot_expires_at==="string"?Date.parse(c.pilot_expires_at):NaN;
  return c.enabled===true&&c.pilot_user_id===user&&Number.isFinite(max)&&max>0&&max<=100&&Math.abs(max*100-Math.round(max*100))<0.00001&&
    Number.isFinite(start)&&Number.isFinite(end)&&start<=now&&end>now&&end-start<=7200000?max:null;
}
