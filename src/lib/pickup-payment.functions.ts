import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
const Id=z.string().uuid();
const Money=z.number().finite().nonnegative().max(1000000000).refine(n=>Math.abs(n*100-Math.round(n*100))<0.00001);
const Phone=z.string().trim().min(9).max(20).regex(/^[0-9+\-\s()]+$/);
const Channel=z.enum(["MTN","TELECEL","AT"]);
const Claim=z.object({should_submit:z.literal(true),order_id:Id,reference:z.string().regex(/^KV-[a-f0-9]{12}-[0-9]+$/),amount:z.coerce.number().finite().positive().max(1000000000),channel:Channel,payer:z.string().regex(/^0[0-9]{9}$/),attempt_token:Id});
function enabled(){return process.env.KIVORA_PARTNER_PICKUP_PAYMENT_ENABLED==="true";}
async function rpc(name:string,args:Record<string,unknown>){
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
 const {data,error}=await(supabaseAdmin as any).rpc(name,args);
 if(error)throw Error("Unable to confirm pickup payment. Check your quotation and orders before retrying.");
 return data;
}
async function submit(raw:unknown,otp?:string,expectedId?:string){
 const c=Claim.parse(raw);if(expectedId&&c.order_id!==expectedId)throw Error("Invalid payment claim");
 let stage:"otp_required"|"prompt"|"review"="review";
 try{const {moolrePickupCollect}=await import("./moolre.server");stage=await moolrePickupCollect({channel:c.channel,payer:c.payer,amount:c.amount,reference:c.reference,otp});}catch{/* ambiguous result: no automatic retry */}
 const saved=await rpc("pickup_record_provider_result",{_order_id:c.order_id,_attempt_token:c.attempt_token,_result:stage});
 return {order_id:c.order_id,stage:z.enum(["otp_required","prompt","review"]).parse(saved)};
}
export const reviewPickupQuote=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(x=>z.object({quote_id:Id,address_id:Id}).parse(x)).handler(async({context,data})=>{
 const r=await(context.supabase as any).rpc("pickup_review_quote_checkout",{_quote_id:data.quote_id});
 if(r.error||!r.data)throw Error("Quotation unavailable or expired. Request a fresh quote.");
 if(!r.data.already_prepared){const eligible=await(context.supabase as any).rpc("pickup_quote_location_eligible",{_quote_id:data.quote_id,_address_id:data.address_id});if(eligible.error||eligible.data!==true)throw Error("Station outside selected delivery area.");}
 return {...r.data,enabled:r.data.enabled===true&&enabled()};
});
export const beginPickupPayment=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(x=>z.object({quote_id:Id,location:z.object({addressId:Id,region:z.string().trim().min(1).max(80),town:z.string().trim().min(1).max(100)}),expected_total:Money.refine(n=>n>0),items:z.array(z.object({product_id:Id,qty:z.number().int().min(1).max(99),price:Money})).min(1).max(30),delivery_name:z.string().trim().min(2).max(100),delivery_phone:Phone,channel:Channel,payer:Phone}).parse(x)).handler(async({context,data})=>{
 if(!enabled())throw Error("Partner pickup payment is not open yet.");
 const snapshot=await(context.supabase as any).rpc("pickup_review_quote_checkout",{_quote_id:data.quote_id});
 if(snapshot.error||!snapshot.data||snapshot.data.already_prepared!==false)throw Error("Pickup station does not match your delivery location. Check existing orders before retrying.");
 const eligible=await(context.supabase as any).rpc("pickup_quote_location_eligible",{_quote_id:data.quote_id,_address_id:data.location.addressId});
 if(eligible.error||eligible.data!==true)throw Error("Station outside selected delivery area.");
 const {toLocalPhone}=await import("./moolre.server");
 if(!/^0[0-9]{9}$/.test(toLocalPhone(data.payer)))throw Error("Enter a valid Ghana Mobile Money number.");
 const r=await rpc("pickup_begin_provider_payment",{_customer_id:context.userId,_quote_id:data.quote_id,_expected_total:data.expected_total,_expected_items:data.items,_delivery_name:data.delivery_name,_delivery_phone:data.delivery_phone,_channel:data.channel,_payer:data.payer});
 if(r?.should_submit===false)return {order_id:Id.parse(r.order_id),stage:z.enum(["paid","review","otp_required"]).parse(r.stage)};
 return submit(r);
});
export const submitPickupPaymentOtp=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(x=>z.object({order_id:Id,otp:z.string().regex(/^\d{4,10}$/)}).parse(x)).handler(async({context,data})=>{
 if(!enabled())throw Error("Pickup payments are not open yet.");
 const w=await(context.supabase as any).rpc("pickup_customer_payment_workspace",{_order_id:data.order_id});
 if(w.error||w.data?.partner!==true||w.data?.grouped!==false||w.data?.otp_available!==true)throw Error("OTP submission unavailable. Check payment status.");
 const r=await rpc("pickup_claim_provider_otp",{_customer_id:context.userId,_order_id:data.order_id});
 if(r?.should_submit===false)return {order_id:data.order_id,stage:z.enum(["paid","review"]).parse(r.stage)};
 return submit(r,data.otp,data.order_id);
});
