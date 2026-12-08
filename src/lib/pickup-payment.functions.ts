import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";

const OrderId=z.string().uuid();
const ProviderClaim=z.object({
  order_id:OrderId,reference:z.string().min(10).max(80),amount:z.coerce.number().finite().positive().max(1000000000),
  channel:z.enum(["MTN","TELECEL","AT"]),payer:z.string().regex(/^0[0-9]{9}$/),attempt_token:OrderId,should_submit:z.literal(true),
});
type Stage="otp_required"|"prompt"|"review"|"paid";
function safeStage(value:unknown):Stage {
  return value==="otp_required"||value==="prompt"||value==="paid"?value:"review";
}
// No caller may provide a provider reference, amount, payer or channel during
// OTP continuation. These fields come exclusively from the locked reservation.
async function submitClaim(db:SupabaseClient,raw:unknown,otp?:string):Promise<Stage>{
  const claim=ProviderClaim.parse(raw);
  const { moolreCollectPartner }=await import("./moolre.server");
  let result:"otp_required"|"prompt"|"review"="review";
  try{result=await moolreCollectPartner({channel:claim.channel,payer:claim.payer,amount:claim.amount,externalref:claim.reference,...(otp?{otpcode:otp}:{})});}
  catch{ /* Ambiguous network result: do not retry the charge. */ }
  try{
    const recorded=await db.rpc("pickup_record_provider_result",{_order_id:claim.order_id,_attempt_token:claim.attempt_token,_result:result});
    if(recorded.error)return "review";
    return safeStage(recorded.data);
  }catch{return "review";}
}
export const startPartnerPickupPayment=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator(input=>z.object({
    quote_id:OrderId,
    expected_total:z.number().finite().positive().max(1000000000),
    expected_items:z.array(z.object({product_id:OrderId,qty:z.number().int().min(1).max(99),price:z.number().finite().min(0).max(1000000000)})).min(1).max(30),
    delivery_name:z.string().trim().min(2).max(100),
    delivery_phone:z.string().trim().min(7).max(20).regex(/^[0-9+ ()-]+$/),
    channel:z.enum(["MTN","TELECEL","AT"]),
    payer:z.string().trim().min(9).max(20).regex(/^[0-9+ ()-]+$/),
  }).parse(input))
  .handler(async({data,context})=>{
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const db=supabaseAdmin as unknown as SupabaseClient;
    const r=await db.rpc("pickup_begin_provider_payment",{_customer_id:context.userId,_quote_id:data.quote_id,_expected_total:data.expected_total,
      _expected_items:data.expected_items,_delivery_name:data.delivery_name,_delivery_phone:data.delivery_phone,_channel:data.channel,_payer:data.payer});
    if(r.error)throw new Error(r.error.message);
    const order_id=OrderId.parse(r.data?.order_id);
    const stage:Stage=r.data.should_submit===true?await submitClaim(db,r.data):safeStage(r.data.stage);
    return {order_id,stage};
  });
export const submitPartnerPickupOtp=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator(input=>z.object({order_id:OrderId,otp:z.string().trim().regex(/^[0-9]{4,10}$/)}).parse(input))
  .handler(async({data,context})=>{
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const db=supabaseAdmin as unknown as SupabaseClient;
    const r=await db.rpc("pickup_claim_provider_otp",{_customer_id:context.userId,_order_id:data.order_id});
    if(r.error)throw new Error(r.error.message);
    const stage:Stage=r.data?.should_submit===true?await submitClaim(db,r.data,data.otp):safeStage(r.data?.stage);
    return {order_id:data.order_id,stage};
  });
