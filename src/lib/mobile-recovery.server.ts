import {supabaseAdmin} from "@/integrations/supabase/client.server";
import {sendSMS} from "@/lib/sms.server";

const admin=supabaseAdmin as any;
const unavailable=()=>Error("Recovery temporarily unavailable. Try again later.");
const invalid=()=>Error("Invalid or expired code. Request a new code.");
async function digest(value:string){
 const secret=process.env.KIVORA_MOBILE_AUTH_SECRET;
 if(!secret||secret.length<32)throw unavailable();
 const enc=new TextEncoder(),key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
}
async function limit(bucket:string,seconds:number,max:number){
 const {data,error}=await admin.rpc("mobile_auth_rate_hit",{p_bucket:bucket,p_seconds:seconds,p_limit:max});
 if(error)throw unavailable();
 if(data!==true)throw Error("Too many requests. Try again later.");
}
async function owner(phone:string){
 const {data,error}=await supabaseAdmin.from("profiles").select("id,phone_verified_at").eq("phone",phone).not("phone_verified_at","is",null).limit(2);
 if(error)throw unavailable();
 return data?.length===1?data[0]:null;
}
function code6(){
 const a=new Uint32Array(1);do{crypto.getRandomValues(a)}while(a[0]>=4294000000);
 return String(a[0]%1000000).padStart(6,"0");
}
export async function requestRecoveryCode(phone:string){
 if(!/^233[235]\d{8}$/.test(phone))throw Error("Enter a valid Ghana phone number.");
 const phoneKey=await digest("rate:phone:"+phone);
 await limit("global:sms",60,20);
 await limit("recovery-send:"+phoneKey,60,1);
 await limit("send-phone:"+phoneKey,600,3);
 const challenge=crypto.randomUUID(),identity=await owner(phone);
 if(!identity)return {challenge};
 const code=code6(),codeHash=await digest("recovery:"+phone+":"+challenge+":"+code);
 const {error}=await admin.from("mobile_recovery_challenges").upsert({
  phone,user_id:identity.id,owner_verified_at:identity.phone_verified_at,challenge_id:challenge,code_hash:codeHash,
  expires_at:new Date(Date.now()+300000).toISOString(),attempts:0,consumed_at:null
 },{onConflict:"phone"});
 if(error)throw unavailable();
 const sent=await sendSMS(phone,code+" is your Kivora password reset code. Valid 5 mins. Do not share.");
 if(!sent.ok){
  await admin.from("mobile_recovery_challenges").delete().eq("phone",phone).eq("challenge_id",challenge);
  // Do not reveal account existence through provider delivery failures.
 }
 return {challenge};
}
export async function finishRecovery(input:{phone:string;challenge:string;code:string;password:string}){
 const {phone,challenge,code,password}=input;
 if(!/^233[235]\d{8}$/.test(phone)||!/^\d{6}$/.test(code))throw invalid();
 if(password.length<8||new TextEncoder().encode(password).length>72)throw Error("Use at least 8 characters and at most 72 bytes.");
 const phoneKey=await digest("rate:phone:"+phone);
 await limit("global:recovery-verify",60,120);
 await limit("recovery-verify:"+phoneKey,600,12);
 const {data:row,error:readError}=await admin.from("mobile_recovery_challenges").select("user_id,owner_verified_at").eq("phone",phone).eq("challenge_id",challenge).maybeSingle();
 if(readError)throw unavailable();
 if(!row)throw invalid();
 const hash=await digest("recovery:"+phone+":"+challenge+":"+code);
 const {data:id,error}=await admin.rpc("mobile_claim_recovery",{p_phone:phone,p_challenge:challenge,p_hash:hash});
 if(error)throw unavailable();
 if(typeof id!=="string"||id!==row.user_id)throw invalid();
 // The database claim and Auth update are separate operations. Check the same verified association again.
 const identity=await owner(phone);
 if(!identity||identity.id!==id||identity.phone_verified_at!==row.owner_verified_at)throw invalid();
 const {error:updateError}=await supabaseAdmin.auth.admin.updateUserById(id,{password});
 if(updateError)throw Error("Could not reset password. Request a new code and choose a strong password.");
 return {ok:true};
}
