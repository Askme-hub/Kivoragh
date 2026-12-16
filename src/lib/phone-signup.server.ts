import {createClient} from "@supabase/supabase-js";
import {supabaseAdmin} from "@/integrations/supabase/client.server";
import {sendSMS} from "@/lib/sms.server";

const admin=supabaseAdmin as any;
const phonePattern=/^233[235]\d{8}$/;
async function digest(value:string){
 const secret=process.env.KIVORA_MOBILE_AUTH_SECRET;
 if(!secret||secret.length<32)throw Error("Registration temporarily unavailable.");
 const enc=new TextEncoder();
 const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
}
async function limit(bucket:string,seconds:number,max:number){
 const {data,error}=await admin.rpc("mobile_auth_rate_hit",{p_bucket:bucket,p_seconds:seconds,p_limit:max});
 if(error)throw Error("Registration temporarily unavailable.");
 if(data!==true)throw Error("Too many requests. Try again later.");
}
function assertPhone(phone:string){if(!phonePattern.test(phone))throw Error("Enter a valid Ghana phone number.");}
async function verifiedOwnerExists(phone:string){
 const {data,error}=await supabaseAdmin.from("profiles").select("id").eq("phone",phone).not("phone_verified_at","is",null).limit(1);
 if(error)throw Error("Registration temporarily unavailable.");
 return !!data?.length;
}
function randomCode(){
 const a=new Uint32Array(1);do{crypto.getRandomValues(a)}while(a[0]>=4294000000);
 return String(a[0]%1000000).padStart(6,"0");
}
export async function requestSignupCode(phone:string){
 assertPhone(phone);
 const phoneKey=await digest("rate:phone:"+phone);
 await limit("global:sms",60,20);
 await limit("signup-send:"+phoneKey,60,1);
 await limit("send-phone:"+phoneKey,600,3);
 const challenge=crypto.randomUUID();
 // Same response for a number already owned by a verified account; never create or replace that account.
 if(await verifiedOwnerExists(phone))return {challenge};
 const code=randomCode(),codeHash=await digest("signup:"+phone+":"+challenge+":"+code);
 const {error}=await admin.from("phone_signup_challenges").upsert({
  phone,challenge_id:challenge,code_hash:codeHash,expires_at:new Date(Date.now()+300000).toISOString(),attempts:0,consumed_at:null
 },{onConflict:"phone"});
 if(error)throw Error("Registration temporarily unavailable.");
 const sent=await sendSMS(phone,code+" is your Kivora registration code. Valid 5 mins. Do not share.");
 if(!sent.ok){
  await admin.from("phone_signup_challenges").delete().eq("phone",phone).eq("challenge_id",challenge);
  throw Error("Could not send SMS. Try again later.");
 }
 return {challenge};
}
export async function finishPhoneSignup(input:{phone:string;challenge:string;code:string;name:string;password:string;referral_code?:string;agree:true}){
 const {phone,challenge,code,password}=input;
 assertPhone(phone);
 const name=input.name.trim();
 if(name.length<2||name.length>80||!/^\d{6}$/.test(code)||password.length<8||new TextEncoder().encode(password).length>72||input.agree!==true)throw Error("Invalid registration details.");
 const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_PUBLISHABLE_KEY;
 if(!url||!key)throw Error("Registration temporarily unavailable.");
 const phoneKey=await digest("rate:phone:"+phone);
 await limit("global:signup-verify",60,120);
 await limit("signup-verify:"+phoneKey,600,12);
 const {data:row,error:readError}=await admin.from("phone_signup_challenges").select("*").eq("phone",phone).eq("challenge_id",challenge).maybeSingle();
 if(readError)throw Error("Registration temporarily unavailable.");
 const invalid=()=>Error("Invalid or expired code. Request a new code, or sign in if you already have an account.");
 if(!row||row.consumed_at||row.attempts>=5||Date.parse(row.expires_at)<=Date.now())throw invalid();
 const hash=await digest("signup:"+phone+":"+challenge+":"+code);
 const now=new Date().toISOString();
 if(row.code_hash!==hash){
  const {error}=await admin.from("phone_signup_challenges").update({attempts:row.attempts+1})
   .eq("phone",phone).eq("challenge_id",challenge).eq("attempts",row.attempts).is("consumed_at",null).gt("expires_at",now);
  if(error)throw Error("Registration temporarily unavailable.");
  throw invalid();
 }
 const {data:claimed,error:claimError}=await admin.from("phone_signup_challenges").update({consumed_at:now})
  .eq("phone",phone).eq("challenge_id",challenge).eq("attempts",row.attempts).is("consumed_at",null).gt("expires_at",now).select("challenge_id").maybeSingle();
 if(claimError||!claimed)throw invalid();
 if(await verifiedOwnerExists(phone))throw invalid();
 // Preserve existing legacy identities: Auth uniqueness rejects a duplicate synthetic address.
 const email="p"+phone+"@phone.kivora.shop";
 const {data:created,error:createError}=await supabaseAdmin.auth.admin.createUser({
  email,password,email_confirm:true,user_metadata:{display_name:name,phone,terms_accepted_at:now,referral_code:(input.referral_code??"").trim().toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,16)}
 });
 if(createError||!created.user)throw Error("Could not create account. Sign in if you already have one, or contact support.");
 const {data:profile,error:profileError}=await supabaseAdmin.from("profiles").update({
  phone,email:null,phone_verified_at:now,terms_accepted_at:now
 }).eq("id",created.user.id).select("id").maybeSingle();
 if(profileError||!profile)throw Error("Could not complete registration. Contact support before retrying.");
 const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const {data,error}=await client.auth.signInWithPassword({email,password});
 if(error||!data.session||data.session.user.id!==created.user.id)throw Error("Account created. Please sign in.");
 return {access_token:data.session.access_token,refresh_token:data.session.refresh_token};
}
