import {createHmac} from "crypto";
import {supabaseAdmin} from "@/integrations/supabase/client.server";
import {moolreDiningSend} from "./moolre.server";
import {diningNext,type DiningStep} from "./dining-collection-flow";
import {reconcileDiningPayment} from "./dining-payment.server";
const db=supabaseAdmin as any;
const enabled=()=>process.env.KIVORA_DINING_MOMO_COLLECTION_ENABLED==="true"&&process.env.KIVORA_DINING_MOMO_RECONCILIATION_ENABLED==="true";
async function transition(ref:string,from:string,to:string){
 const {data,error}=await db.rpc("dining_prepaid_step",{_ref:ref,_from:from,_to:to});
 return !error&&data===true;
}

type Credentials={id:string;secret:string};
type Channel="MTN"|"TELECEL"|"AT";
type Input=({action:"fee";token:string;slug:string;menu:number}|(Credentials&(
 {action:"payment"}|{action:"otp";payer:string;channel:Channel;otp:string}|
 {action:"prepay";token:string;slug:string;phone:string;name:string;items:unknown[];fee:number;total:number;channel:Channel}
)));
const refused={ok:false,refused:true,value:null};
export async function prepaid(input:Input){
 const args=input.action==="fee"?null:{_id:input.id,_secret:input.secret};
 if(input.action==="payment"){
  const poll=await db.rpc("dining_prepaid_poll",args);
  if(typeof poll.data==="string"){try{await reconcileDiningPayment(poll.data);}catch{/* leave pending */}}
  const result=await db.rpc("dining_prepaid_status",args);
  return {ok:!result.error,refused:false,value:result.data};
 }
 const secret=process.env.KIVORA_DINING_PAYER_HMAC_SECRET;
 if(!enabled()||process.env.KIVORA_DINING_PREPAID_ENABLED!=="true"||!secret||secret.length<32)return refused;
 if(input.action==="fee"){
  const result=await db.rpc("dining_prepaid_quote",{_token:input.token,_slug:input.slug,_menu:input.menu});
  return {ok:!result.error&&!!result.data,refused:false,value:result.data};
 }
 const isOtp=input.action==="otp";
 const payer=isOtp?input.payer:"0"+input.phone.slice(3);
 const digest=createHmac("sha256",secret).update(payer).digest("hex");
 const bound={...args,_digest:digest,_channel:input.channel};
 const {data,error}=isOtp?await db.rpc("dining_prepaid_otp",bound):await db.rpc("dining_prepaid_start",{...bound,_token:input.token,_slug:input.slug,_name:input.name,_phone:input.phone,_items:input.items,_fee:input.fee,_total:input.total});
 if(error||!data)return {ok:false,refused:error?.code==="P0001"||isOtp,value:null};
 const accepted={ok:true,refused:false,value:input.id};
 if(!data.send)return accepted;
 const ref=String(data.reference),amount=Number(data.amount);
 let step:DiningStep=isOtp?"otp_claimed":"initial_claimed";
 const common={reference:ref,amount,payer,channel:input.channel};
 try{
  const code=await moolreDiningSend({...common,otp:isOtp?input.otp:undefined});
  let next=diningNext(step,code);
  if(!await transition(ref,step,next))return accepted;
  if(next==="continuation_claimed"){
   step="continuation_claimed";
   next=diningNext(step,await moolreDiningSend({...common,continuation:true}));
   if(!await transition(ref,step,next))return accepted;
  }
  return accepted;
 }catch{
  try{await transition(ref,step,"review");}catch{/* No retry, claim is persisted. */}
  return accepted;
 }
}
