import {createHmac} from "crypto";
import {supabaseAdmin} from "@/integrations/supabase/client.server";
import {moolreDiningSend} from "./moolre.server";
import {diningNext,type DiningStep} from "./dining-collection-flow";
import {reconcileDiningPayment} from "./dining-payment.server";
type Cred={token:string;slug:string;secret:string};
type Payer={payer:string;channel:"MTN"|"TELECEL"|"AT"};
type Input=Cred&({action:"quote"|"status"}|(Payer&({action:"start";fee:number;total:number}|{action:"otp";otp:string})));
const db=supabaseAdmin as any;
const enabled=()=>process.env.KIVORA_DINING_MOMO_COLLECTION_ENABLED==="true"&&process.env.KIVORA_DINING_MOMO_RECONCILIATION_ENABLED==="true";
async function transition(ref:string,from:string,to:string){
 const {data,error}=await db.rpc("dine_in_momo_transport_transition",{_ref:ref,_from:from,_to:to});
 return !error&&data===true;
}
export async function runDiningMomoAction(input:Input){
 if(!enabled())return {available:false,message:"Restaurant Mobile Money not available."};
 const args={_token:input.token,_slug:input.slug,_secret:input.secret};
 if(input.action==="quote"){
  const {data,error}=await db.rpc("dine_in_momo_quote",args);
  return {available:!error&&!!data,quote:error?null:data};
 }
 if(input.action==="status"){
  const {data,error}=await db.rpc("dine_in_momo_transport_status",{...args,_poll:true});
  if(error||!data)return {available:false,message:"Payment status unavailable."};
  if(data.poll_allowed&&typeof data.reference==="string"){
   try{await reconcileDiningPayment(data.reference);}catch{/* Keep unresolved. */}
  }
  const {data:latest}=await db.rpc("dine_in_momo_transport_status",{...args,_poll:false});
  return {available:true,state:latest?.state??data.state,stage:latest?.stage??data.stage,menu_total:data.menu_total,provider_fee:data.provider_fee,total_to_pay:data.total_to_pay};
 }
 if(input.action!=="start"&&input.action!=="otp")return {available:false};
 const secret=process.env.KIVORA_DINING_PAYER_HMAC_SECRET;
 if(!secret||secret.length<32)return {available:false,message:"Restaurant Mobile Money not configured."};
 const digest=createHmac("sha256",secret).update(input.payer).digest("hex");
 const payerArgs={...args,_digest:digest,_channel:input.channel};
 const isOtp=input.action==="otp";
 const {data,error}=isOtp?await db.rpc("dine_in_momo_claim_otp",payerArgs):await db.rpc("dine_in_momo_start_transport",{...payerArgs,_fee:input.fee,_total:input.total});
 if(error||!data)return {available:false,message:"Payment not started. Check current status or ask staff."};
 if(!isOtp&&!data.send)return {available:true,state:data.state,stage:data.stage};
 const ref=String(data.reference),amount=Number(data.amount);
 let step:DiningStep=isOtp?"otp_claimed":"initial_claimed";
 const common={reference:ref,amount,payer:input.payer,channel:input.channel};
 try{
  const code=await moolreDiningSend({...common,otp:isOtp?input.otp:undefined});
  let next=diningNext(step,code);
  if(!await transition(ref,step,next))return {available:true,state:"claimed",stage:"review"};
  if(next==="continuation_claimed"){
   step="continuation_claimed";
   next=diningNext(step,await moolreDiningSend({...common,continuation:true}));
   if(!await transition(ref,step,next))return {available:true,state:"claimed",stage:"review"};
  }
  return {available:true,state:"claimed",stage:next};
 }catch{
  try{await transition(ref,step,"review");}catch{/* No retry, claim is persisted. */}
  return {available:true,state:"claimed",stage:"review"};
 }
}
