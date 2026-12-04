import {z} from "zod";
import {supabaseAdmin} from "@/integrations/supabase/client.server";
import {origins,options,publicClient,rate,readBody,reply} from "./mobile-auth.server";
import {checkOwnedMoolrePayment} from "./moolre-status.server";
import {isRecoverableMoolreOrder,recoveryResponse} from "./mobile-payment-recovery";
export {options};
const schema=z.object({order_id:z.string().uuid()}).strict();
export async function handleMobilePaymentStatus(request:Request){
 const origin=request.headers.get("origin");
 if(origin&&!origins.has(origin))return reply(request,403,{error:"Origin not allowed"});
 // Deliberate opt-in after staging tests. No new payment request is sent by this endpoint.
 if(process.env.KIVORA_MOBILE_PAYMENT_RECOVERY_ENABLED!=="true")return reply(request,503,{error:"In-app payment verification is not activated. Check the existing website order page."});
 const token=request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/)?.[1];
 if(!token)return reply(request,401,{error:"Sign in again."});
 try{
  const {data,error}=await publicClient().auth.getUser(token);
  if(error||!data.user)return reply(request,401,{error:"Sign in again."});
  const user=data.user.id;
  if(!await rate("global:mobile-payment-check",60,60)||!await rate("mobile-payment-check:"+user,60,6))return reply(request,429,{error:"Too many checks. Try again shortly."});
  let parsed;try{parsed=schema.safeParse(await readBody(request))}catch{return reply(request,400,{error:"Invalid request."})}
  if(!parsed.success)return reply(request,400,{error:"Invalid request."});
  const {order_id}=parsed.data;
  const {data:order,error:orderError}=await supabaseAdmin.from("orders").select("id,payment_reference,payment_method,payment_status,status").eq("id",order_id).eq("user_id",user).maybeSingle();
  if(orderError)return reply(request,503,{error:"Unable to verify payment. Do not pay again until the existing order has been checked."});
  if(!order)return reply(request,404,{error:"Order unavailable."});
  if(!isRecoverableMoolreOrder(order))return reply(request,409,{error:"This order does not have a recognized Moolre payment request. Use the official order page."});
  const result=await checkOwnedMoolrePayment(order_id,user);
  return reply(request,200,recoveryResponse(result.status));
 }catch{return reply(request,503,{error:"Payment verification could not be completed. Do not submit another payment; check your order or contact support."})}
}
