import {createHmac,randomInt} from "node:crypto";
import {supabaseAdmin} from "@/integrations/supabase/client.server";
import {sendSMS} from "./sms.server";
const db=supabaseAdmin as any;
const active=()=>process.env.KIVORA_DINING_SMS_ENABLED==="true"&&!!process.env.BULKSMSGHANA_API_KEY;
const digest=(key:string,value:string)=>createHmac("sha256",key).update(value).digest("hex");
type Cred={token:string;slug:string;secret:string};
type Input=Cred&({action:"status"|"revoke"}|{action:"start";phone:string}|{action:"verify";code:string});
const args=(i:Cred)=>({_token:i.token,_slug:i.slug,_secret:i.secret});
export async function dispatchDiningSms(seller:string,visit:string|null){
 if(!active())return;
 for(let n=0;n<4;n++){
  const {data:j,error}=await db.rpc("dine_in_sms_claim",{_seller:seller,_visit:visit});
  if(error||!j)break;
  if(!j.phone)continue;
  const ref=String(j.entity_id).slice(0,8).toUpperCase();
  const table=String(j.table_label??"").replace(/[^a-zA-Z0-9 ._-]/g," ").slice(0,25);
  const amount=Number(j.amount).toFixed(2);
  const messages:Record<string,string>={
   seller_order:"Kivora: New restaurant order "+ref+" at "+table+". Check your kitchen dashboard.",
   guest_order:"Kivora: Your restaurant order "+ref+" has been received.",
   guest_served:"Kivora: Your restaurant order "+ref+" is marked served. Enjoy your meal!",
   guest_paid:"Kivora: Restaurant bill "+ref+" settled. Meal total GHS "+amount+". See your dining page for receipt and any provider fee.",
  };
  let ok=false;
  try{if(messages[j.event])ok=(await sendSMS(j.phone,messages[j.event])).ok;}catch{/* uncertain, never retry */}
  await db.rpc("dine_in_sms_finish",{_id:j.id,_success:ok});
 }
}
export async function runDiningSms(i:Input){
 const key=process.env.KIVORA_DINING_SMS_HMAC_SECRET;
 if(!active()||!key||key.length<32)return {status:"disabled"};
 const {data:scope,error}=await db.rpc("dine_in_sms_guest_scope",{...args(i),_revoke:i.action==="revoke"});
 if(error||!scope||!scope.enabled)return {status:"disabled"};
 if(i.action==="revoke")return {status:"off"};
 if(i.action==="start"){
  const phone="233"+i.phone.slice(1);
  const code=String(randomInt(0,1000000)).padStart(6,"0");
  const {data:claimed}=await db.rpc("dine_in_sms_start",{...args(i),_phone:phone,_phone_digest:digest(key,"phone:"+phone),_code_digest:digest(key,"code:"+scope.visit_id+":"+code)});
  if(claimed!==true)return {status:"unavailable"};
  try{await sendSMS(phone,"Kivora dining verification: "+code+". Expires in 10 minutes. Only enter this code on your dining page.");}catch{/* single claim */}
  return {status:"code"};
 }
 if(i.action==="verify"){
  const {data:verified}=await db.rpc("dine_in_sms_verify",{...args(i),_digest:digest(key,"code:"+scope.visit_id+":"+i.code)});
  return {status:verified===true?"verified":"invalid"};
 }
 try{await dispatchDiningSms(scope.seller_id,scope.visit_id);}catch{/* messaging is best effort */}
 return {status:String(scope.status)};
}
export async function dispatchDiningSmsForGuest(i:Cred){
 if(!active())return;
 const {data:scope}=await db.rpc("dine_in_sms_guest_scope",{...args(i),_revoke:false});
 if(scope?.enabled)await dispatchDiningSms(scope.seller_id,scope.visit_id);
}

/** Scheduled worker: maintain expired jobs even when sending is disabled. */
export async function runDiningSmsWorker(){
 const {error:cleanupError}=await db.rpc("dine_in_direct_cleanup");
 if(cleanupError&&cleanupError.code!=="PGRST202")throw Error("Dining contact cleanup unavailable");
 const {data:scopes,error}=await db.rpc("dine_in_sms_worker_scopes");
 if(error||!Array.isArray(scopes))throw Error("Worker unavailable");
 if(active())for(const seller of scopes)await dispatchDiningSms(seller,null);
 return {ok:true};
}
