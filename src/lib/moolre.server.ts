// Server-only Moolre Mobile Money helpers (https://docs.moolre.com).
import { createHmac, timingSafeEqual } from "crypto";
import { masterStatusCode } from "./master-payment-status";
import { runMasterCollection } from "./master-collection-flow";

export type MoolreChannel = "MTN" | "TELECEL" | "AT";

function creds() {
  const user = process.env.MOOLRE_API_USER;
  const pubkey = process.env.MOOLRE_PUBKEY;
  const account = process.env.MOOLRE_ACCOUNT_NUMBER;
  if (!user || !pubkey || !account) throw new Error("Mobile Money payment is not set up yet. Please use Pay on Delivery for now.");
  return { user, pubkey, account };
}

async function call(path: string, body: Record<string, unknown>, idempotencyKey?: string, signal?: AbortSignal) {
  const { user, pubkey } = creds();
  const headers: Record<string, string> = { "Content-Type": "application/json", "X-API-USER": user, "X-API-PUBKEY": pubkey };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const res = await fetch(`https://api.moolre.com${path}`, { method: "POST", headers, body: JSON.stringify(body), signal });
  const json: any = await res.json().catch(() => ({}));
  return json as { status?: number; code?: string; message?: string | null; data?: any; error?: { message?: string }; meta?: {requestid?: unknown} };
}

/** Local 0-prefixed format required by Moolre. */
export function toLocalPhone(phone: string) {
  const d = phone.replace(/\D/g, "");
  if (d.startsWith("233") && d.length === 12) return "0" + d.slice(3);
  if (d.length === 9) return "0" + d;
  return d;
}

export type CollectResult = { next: "otp" | "prompt" | "error"; message?: string };

export async function moolreCollect(opts: { channel: MoolreChannel; payer: string; amount: number; externalref: string; otpcode?: string; label?: string }, verified = false): Promise<CollectResult> {
  if (opts.externalref.startsWith("KVG-")) throw new Error("Grouped payments require the dedicated payment workflow.");
  const { account } = creds();
  const body: Record<string, unknown> = {
    type: 1, channel: opts.channel, currency: "GHS", payer: toLocalPhone(opts.payer),
    amount: opts.amount.toFixed(2), externalref: opts.externalref, accountnumber: account,
    reference: opts.label ?? "Kivora order",
  };
  if (opts.otpcode) body.otpcode = opts.otpcode;
  const r = await call("/open/transact/payment", body, verified ? opts.externalref : undefined);
  switch (r.code) {
    case "TP14": return { next: "otp", message: "Enter the code Moolre sent to your phone by SMS." };
    case "TP17":
      if (verified) throw new Error("Mobile Money continuation needs status verification.");
      return moolreCollect({ ...opts, otpcode: undefined }, true);
    case "TR099":
    case "TP18": return { next: "prompt" };
    case "OTP429": return { next: "error", message: "Too many code attempts. Please wait a few minutes and try again." };
    default: return { next: "error", message: r.error?.message ?? r.message ?? "Mobile Money request failed. Please try again." };
  }
}

/** txstatus: 1 paid, 2 failed, 0 pending. */
export async function moolreStatus(externalref: string): Promise<{ txstatus: 0 | 1 | 2; reason?: string; amount?: number; externalref?: string }> {
  if (externalref.startsWith("KVG-")) throw new Error("Grouped payments require the dedicated payment workflow.");
  const { account } = creds();
  // Bound ordinary status checks only; collection and master payment behavior is unchanged.
  const r = await call("/open/transact/status", { type: 1, idtype: 1, id: externalref, accountnumber: account }, undefined, AbortSignal.timeout(15_000));
  const tx = Number(r.data?.txstatus ?? 0);
  const amountValue = r.data?.amount;
  const amount = amountValue == null ? undefined : Number(amountValue);
  return {
    txstatus: tx === 1 ? 1 : tx === 2 ? 2 : 0,
    reason: r.data?.reason,
    amount: Number.isFinite(amount) ? amount : undefined,
    externalref: typeof r.data?.externalref === "string" ? r.data.externalref : undefined,
  };
}

/** Verify `X-Moolre-Signature: t=...,v1=...` (HMAC-SHA256 of "t.body" with the wallet secret). */
export function verifyMoolreSignature(rawBody: string, header: string | null, secret: string) {
  const parts = Object.fromEntries(String(header ?? "").split(",").map((p) => p.trim().split("=", 2)));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - t) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(String(parts.v1));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Status-only master reconciliation. Never submit internal allocations. */
export async function moolreMasterStatus(reference: string) {
  if (!/^KVG-PAY-[a-f0-9]{32}$/.test(reference)) throw new Error("Invalid master reference");
  const { account } = creds();
  const r = await call("/open/transact/status", { type: 1, idtype: 1, id: reference, accountnumber: account });
  const d = r.data;
  const code=typeof r.code==="string"&&/^[A-Z0-9_]{1,32}$/.test(r.code)?r.code:null;
  const requestId=typeof r.meta?.requestid==="string"&&/^[A-Za-z0-9._-]{8,64}$/.test(r.meta.requestid)?r.meta.requestid:null;
  console.info("Moolre master status",{reference,code,requestId,txstatus:masterStatusCode(d?.txstatus)});
  return {
    code,requestId,
    txstatus: masterStatusCode(d?.txstatus),
    reference: d?.externalref,
    transactionId: d?.transactionid,
    accountMatches: String(d?.accountnumber ?? "") === account,
    amount: d?.amount,
    currency: d?.currency,
  };
}

/** One claimed master attempt, including a bounded TP17 continuation. */
export async function moolreMasterCollect(opts: { channel: MoolreChannel; payer: string; amount: number; reference: string; otp?: string }, continuationAllowed:()=>Promise<boolean>) {
  if (process.env.KIVORA_GROUPED_PAYMENT_ENABLED !== "true" || process.env.KIVORA_GROUPED_RECONCILIATION_ENABLED !== "true" || process.env.KIVORA_GROUPED_CHECKOUT_ENABLED !== "true") throw new Error("Master payments disabled");
  if (!/^KVG-PAY-[a-f0-9]{32}$/.test(opts.reference) || !/^0[0-9]{9}$/.test(opts.payer) ||
      !["MTN", "TELECEL", "AT"].includes(opts.channel) || !Number.isFinite(opts.amount) || opts.amount <= 0 ||
      opts.amount > 1000000000 || Math.abs(opts.amount * 100 - Math.round(opts.amount * 100)) > 0.00001 ||
      (opts.otp !== undefined && !/^\d{4,10}$/.test(opts.otp))) throw new Error("Invalid master payment claim");
  const { account } = creds();
  const body: Record<string, unknown> = {
    type: 1, channel: opts.channel, currency: "GHS", payer: opts.payer,
    amount: opts.amount.toFixed(2), externalref: opts.reference, accountnumber: account,
    reference: "Kivora master checkout",
  };
  return runMasterCollection(body,opts.reference,opts.otp,async(request,idempotencyKey)=>{
    const r=await call("/open/transact/payment",request,idempotencyKey);
    console.info("Moolre master collection",{reference:opts.reference,code:typeof r.code==="string"&&/^[A-Z0-9_]{1,32}$/.test(r.code)?r.code:null,requestId:typeof r.meta?.requestid==="string"&&/^[A-Za-z0-9._-]{8,64}$/.test(r.meta.requestid)?r.meta.requestid:null,continuation:!!idempotencyKey});
    return r;
  },continuationAllowed);
}

/** One reservation-authorized pickup payment request. No recursive continuation. */
export async function moolrePickupCollect(opts:{channel:MoolreChannel;payer:string;amount:number;reference:string;otp?:string}){
 if(process.env.KIVORA_PARTNER_PICKUP_PAYMENT_ENABLED!=="true")throw Error("Pickup payments disabled");
 if(!/^KV-[a-f0-9]{12}-[0-9]+$/.test(opts.reference)||!/^0[0-9]{9}$/.test(opts.payer)||!["MTN","TELECEL","AT"].includes(opts.channel)||!Number.isFinite(opts.amount)||opts.amount<=0||opts.amount>1000000000||Math.abs(opts.amount*100-Math.round(opts.amount*100))>0.00001||(opts.otp!==undefined&&!/^\d{4,10}$/.test(opts.otp)))throw Error("Invalid pickup payment claim");
 const {account}=creds();
 const body:Record<string,unknown>={type:1,channel:opts.channel,currency:"GHS",payer:opts.payer,amount:opts.amount.toFixed(2),externalref:opts.reference,accountnumber:account,reference:"Kivora pickup order"};
 if(opts.otp!==undefined)body.otpcode=opts.otp;
 const r=await call("/open/transact/payment",body);
 if(r.code==="TP14")return "otp_required" as const;
 if(r.code==="TR099"||r.code==="TP18")return "prompt" as const;
 return "review" as const;
}

/** Dining-only authoritative status lookup. Missing fields fail closed in the verifier. */
export async function moolreDiningStatus(reference:string){
 if(!/^KV[DP]-[a-f0-9]{32}$/.test(reference))throw new Error("Invalid dining reference");
 const {account}=creds();
 const r=await call("/open/transact/status",{type:1,idtype:1,id:reference,accountnumber:account},undefined,AbortSignal.timeout(15_000));
 const d=r.data;
 return {txstatus:d?.txstatus,reference:d?.externalref,transactionId:d?.transactionid,
  accountMatches:String(d?.accountnumber??"")===account,amount:d?.amount,currency:d?.currency};
}

/** One server-claimed dining collection step; never loops or retries. */
export async function moolreDiningSend(opts:{reference:string;channel:MoolreChannel;payer:string;amount:number;otp?:string;continuation?:boolean}){
 if(process.env.KIVORA_DINING_MOMO_COLLECTION_ENABLED!=="true" || process.env.KIVORA_DINING_MOMO_RECONCILIATION_ENABLED!=="true")throw new Error("Restaurant payment disabled");
 if(!/^KV[DP]-[a-f0-9]{32}$/.test(opts.reference)||!/^0[0-9]{9}$/.test(opts.payer)||!["MTN","TELECEL","AT"].includes(opts.channel)||!Number.isFinite(opts.amount)||opts.amount<=0||opts.amount>1110||Math.abs(opts.amount*100-Math.round(opts.amount*100))>0.00001|| (opts.otp!==undefined&&!/^\d{4,10}$/.test(opts.otp)) || (opts.continuation&&opts.otp!==undefined))throw new Error("Invalid dining collection");
 const {account}=creds();
 const body:Record<string,unknown>={type:1,channel:opts.channel,currency:"GHS",payer:opts.payer,amount:opts.amount.toFixed(2),externalref:opts.reference,accountnumber:account,reference:"Kivora restaurant"};
 if(opts.otp!==undefined)body.otpcode=opts.otp;
 const r=await call("/open/transact/payment",body,opts.continuation?opts.reference:undefined,AbortSignal.timeout(15000));
 return r.code;
}
