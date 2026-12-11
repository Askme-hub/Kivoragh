import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const Id = z.string().uuid();
const Claim = z.object({
  group_id: Id, reference: z.string().regex(/^KVG-PAY-[a-f0-9]{32}$/),
  amount: z.coerce.number().finite().positive().max(1000000000),
  currency: z.literal("GHS"), network: z.enum(["MTN", "TELECEL", "AT"]),
  payer: z.string().regex(/^0[0-9]{9}$/), attempt_token: Id,
  should_submit: z.literal(true), stage: z.enum(["initial_in_flight", "otp_in_flight"]),
});
function requireEnabled() {
  if (process.env.KIVORA_GROUPED_CHECKOUT_ENABLED !== "true" ||
      process.env.KIVORA_GROUPED_PAYMENT_ENABLED !== "true" ||
      process.env.KIVORA_GROUPED_RECONCILIATION_ENABLED !== "true") throw new Error("Grouped payments are not available yet.");
}
async function rpc(name: string, args: Record<string, unknown>) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await (supabaseAdmin as any).rpc(name, args);
  if (error || !data || typeof data !== "object" || Array.isArray(data)) throw new Error("Payment requires support review. Do not pay again until its status is confirmed.");
  return data;
}
async function requireGroupRelease(customerId:string,groupId:string){
 const r=await rpc("pickup_group_payment_release",{_customer_id:customerId,_group_id:groupId});
 if(typeof r.instant!=="boolean"||r.enabled!==true||(r.instant&&process.env.KIVORA_INSTANT_PICKUP_PAYMENT_ENABLED!=="true"))throw Error("Payment initiation is not available for this checkout.");
 return r.instant as boolean;
}
async function submitClaim(raw: unknown, groupId: string, continuationAllowed:()=>Promise<boolean>, otp?: string) {
  const claim = Claim.parse(raw);
  if (claim.group_id !== groupId || claim.stage !== (otp === undefined ? "initial_in_flight" : "otp_in_flight")) throw new Error("Invalid payment authorization");
  let outcome: "otp_required" | "prompt" | "review" = "review";
  try {
    const { moolreMasterCollect } = await import("./moolre.server");
    outcome = await moolreMasterCollect({ channel: claim.network, payer: claim.payer, amount: claim.amount, reference: claim.reference, otp },continuationAllowed);
  } catch {
    // Timeout or malformed response may hide a successful debit.
    // Never retry automatically; retain the original reservation.
  }
  const result = await rpc("complete_checkout_group_provider_attempt", {
    _group_id: groupId, _attempt_token: claim.attempt_token, _outcome: outcome,
  });
  return { stage: result.stage, otp_attempts_remaining: result.otp_attempts_remaining };
}

export const startGroupedMoolrePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ group_id: Id, network: z.enum(["MTN", "TELECEL", "AT"]), payer: z.string().trim().min(9).max(20).regex(/^[0-9+\-\s()]+$/) }).parse(input))
  .handler(async ({ data, context }) => {
    requireEnabled();
    await requireGroupRelease(context.userId,data.group_id);
    const claim = await rpc("begin_checkout_group_provider_payment", {
      _customer_id: context.userId, _group_id: data.group_id, _network: data.network, _payer: data.payer,
    });
    if (claim.should_submit === false) return { stage: claim.stage, otp_attempts_remaining: claim.otp_attempts_remaining };
    return submitClaim(claim, data.group_id, async()=>false);
  });

export const submitGroupedMoolreOtp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ group_id: Id, otp: z.string().trim().regex(/^\d{4,10}$/) }).parse(input))
  .handler(async ({ data, context }) => {
    requireEnabled();
    await requireGroupRelease(context.userId,data.group_id);
    const claim = await rpc("claim_checkout_group_otp_attempt", { _customer_id: context.userId, _group_id: data.group_id });
    return submitClaim(claim, data.group_id, async()=>{
      requireEnabled();
      const instant=await requireGroupRelease(context.userId,data.group_id);
      if(instant){
        const r=await (context.supabase as any).rpc("pickup_instant_cancel_request_status",{_group_id:data.group_id});
        if(r.error||r.data?.requested!==false)return false;
      }
      // The original DB claim is still in flight; no fresh payment claim is issued.
      return true;
    }, data.otp);
  });

export const recoverGroupedMoolrePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ group_id: Id }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: session, error } = await (context.supabase as any).rpc("my_checkout_group_provider_session", { _group_id: data.group_id });
    if (error || !session) throw new Error("Checkout unavailable");
    return session as Record<string, string | number | boolean | null>;
  });

/** Only status reconciliation: never submits a new provider charge. */
export const checkGroupedMoolrePayment=createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator(input=>z.object({group_id:Id}).parse(input))
 .handler(async({data,context})=>{
 const r=await rpc("pickup_group_reconciliation_reference",{_customer_id:context.userId,_group_id:data.group_id});
 if(r.reserved===false)return {status:"not_reserved" as const};
 if(r.reserved!==true||typeof r.reference!=="string"||!/^KVG-PAY-[a-f0-9]{32}$/.test(r.reference))throw Error("Payment requires review.");
 const {reconcileMasterPayment}=await import("./grouped-payment.server");
 const status=await reconcileMasterPayment(r.reference);
 return {status,reference:r.reference};
 });
