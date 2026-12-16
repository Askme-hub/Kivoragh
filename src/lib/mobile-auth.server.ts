import {createClient} from "@supabase/supabase-js";
import {z} from "zod";
import {supabaseAdmin} from "@/integrations/supabase/client.server";
import {sendSMS} from "@/lib/sms.server";

const phoneSchema=z.string().regex(/^233[235][0-9]{8}$/);
const inputSchema=z.discriminatedUnion("action",[
 z.object({action:z.literal("recovery_send"),phone:phoneSchema}),
 z.object({action:z.literal("recovery_finish"),phone:phoneSchema,challenge:z.string().uuid(),code:z.string().regex(/^\d{6}$/),password:z.string().min(8).max(72)}),
 z.object({action:z.literal("signup_send"),phone:phoneSchema}),
 z.object({action:z.literal("signup_finish"),phone:phoneSchema,challenge:z.string().uuid(),code:z.string().regex(/^\d{6}$/),name:z.string().trim().min(2).max(80),password:z.string().min(8).max(72),referral_code:z.string().max(16).optional(),agree:z.literal(true)}),
 z.object({action:z.literal("login"),phone:phoneSchema,password:z.string().min(1).max(72)}),
 z.object({action:z.literal("send"),phone:phoneSchema}),
 z.object({action:z.literal("verify"),phone:phoneSchema,challenge:z.string().uuid(),code:z.string().regex(/^\d{6}$/)})
]);
const enabledActions=new Set<string>(["login","send","verify"]);
const origins=new Set(["https://localhost","https://kivoragh.shop"]);
// Quick view runs the phone app in a browser on this project's own Lovable preview host; no other site's pages may call the service.
const quickView=/^https:\/\/7ead7f49-a03e-492d-8f25-988581215054-[a-z0-9-]+\.lovableproject\.com$/;
export function originAllowed(origin:string){return origins.has(origin)||quickView.test(origin)}
function headers(request:Request){
 const origin=request.headers.get("origin")||"";
 const h=new Headers({"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"});
 if(originAllowed(origin)){h.set("Access-Control-Allow-Origin",origin);h.set("Access-Control-Allow-Headers","content-type, authorization");h.set("Access-Control-Allow-Methods","POST, OPTIONS");}
 return h;
}
function reply(request:Request,status:number,body:object){return new Response(JSON.stringify(body),{status,headers:headers(request)})}
export function options(request:Request){
 if(!originAllowed(request.headers.get("origin")||""))return reply(request,403,{error:"Origin not allowed"});
 return new Response(null,{status:204,headers:headers(request)});
}
function publicClient(){
 const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_PUBLISHABLE_KEY;
 if(!url||!key)throw Error("Unavailable");
 return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
}
async function digest(value:string){
 // Separate server-only HMAC secret; never log or send to the app.
 const secret=process.env.KIVORA_MOBILE_AUTH_SECRET;
 if(!secret||secret.length<32)throw Error("Unavailable");
 const enc=new TextEncoder(),key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
}
async function rate(bucket:string,seconds:number,limit:number){
 // Generated types are updated after the manual migration; fail closed if RPC missing.
 const {data,error}=await (supabaseAdmin as any).rpc("mobile_auth_rate_hit",{p_bucket:bucket,p_seconds:seconds,p_limit:limit});
 if(error)throw Error("Unavailable");
 return data===true;
}
async function readBody(request:Request){
 if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))throw Error("Invalid request");
 if(!request.body)throw Error("Invalid request");
 const reader=request.body.getReader(),decoder=new TextDecoder();let size=0,body="";
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();throw Error("Invalid request");}body+=decoder.decode(value,{stream:true});}
  return JSON.parse(body+decoder.decode());
 }finally{reader.releaseLock();}
}
function randomCode(){
 const a=new Uint32Array(1);do{crypto.getRandomValues(a)}while(a[0]>=4294000000);
 return String(a[0]%1000000).padStart(6,"0");
}
export async function handleMobileAuth(request:Request){
 const origin=request.headers.get("origin");
 if(origin&&!originAllowed(origin))return reply(request,403,{error:"Origin not allowed"});
 let parsed:ReturnType<typeof inputSchema.safeParse>;
 try{parsed=inputSchema.safeParse(await readBody(request));}catch{return reply(request,400,{error:"Invalid request"});}
 if(!parsed.success)return reply(request,400,{error:"Invalid request"});
 const input=parsed.data;
 // Only the actions the phone app ships with are reachable; the others stay off until their screens exist.
 if(!enabledActions.has(input.action))return reply(request,404,{error:"Not available."});
 const limited=()=>reply(request,429,{error:"Too many requests. Try again later."});
 if(input.action==="recovery_send"||input.action==="recovery_finish"){
  try{
   const {requestRecoveryCode,finishRecovery}=await import("./mobile-recovery.server");
   const result=input.action==="recovery_send"?await requestRecoveryCode(input.phone):await finishRecovery(input);
   return reply(request,200,result);
  }catch(e){
   const message=e instanceof Error?e.message:"";
   if(message==="Too many requests. Try again later.")return limited();
   const safe=["Enter a valid Ghana phone number.","Invalid or expired code. Request a new code.","Use at least 8 characters and at most 72 bytes.","Could not reset password. Request a new code and choose a strong password."];
   return safe.includes(message)?reply(request,400,{error:message}):reply(request,503,{error:"Recovery temporarily unavailable. Try again later."});
  }
 }
 if(input.action==="signup_send"||input.action==="signup_finish"){
  try{
   const {requestSignupCode,finishPhoneSignup}=await import("./phone-signup.server");
   const result=input.action==="signup_send"?await requestSignupCode(input.phone):await finishPhoneSignup(input);
   return reply(request,200,result);
  }catch(e){
   const message=e instanceof Error?e.message:"";
   if(message==="Too many requests. Try again later.")return limited();
   if(message==="Registration temporarily unavailable."||message==="Could not send SMS. Try again later.")return reply(request,503,{error:message});
   const safe=["Enter a valid Ghana phone number.","Invalid registration details.","Invalid or expired code. Request a new code, or sign in if you already have an account.","Could not create account. Sign in if you already have one, or contact support.","Could not complete registration. Contact support before retrying.","Account created. Please sign in."];
   return safe.includes(message)?reply(request,400,{error:message}):reply(request,503,{error:"Registration temporarily unavailable."});
  }
 }
 try{
  // Keep existing sign-in rate limits. SMS actions require authentication before using quota.
  if(input.action==="login"){
   if(!await rate("global:login",60,120))return limited();
   const phoneKey=await digest("rate:phone:"+input.phone);
   if(!await rate("login:"+phoneKey,600,8))return limited();
   const ip=request.headers.get("cf-connecting-ip");
   if(ip&&!await rate("ip:"+await digest(ip.slice(0,80)),600,30))return limited();
   const {data:rows,error}=await supabaseAdmin.from("profiles").select("id").eq("phone",input.phone).not("phone_verified_at","is",null).limit(2);
   if(error)throw Error("Unavailable");
   const owner=rows?.length===1?rows[0].id:null;
   if((rows?.length??0)>1)return reply(request,401,{error:"Incorrect phone number or password."});
   let email="p"+input.phone+"@phone.kivora.shop";
   if(owner){
    const {data:identity,error:identityError}=await supabaseAdmin.auth.admin.getUserById(owner);
    if(identityError)throw Error("Unavailable");
    email=identity.user?.email??"";
   }
   if(email){
    const client=publicClient();
    const {data,error}=await client.auth.signInWithPassword({email,password:input.password});
    if(error?.status===429)return limited();
    if(data.session){
     const id=data.session.user.id;
     const {data:profile,error:profileError}=await supabaseAdmin.from("profiles").select("phone").eq("id",id).maybeSingle();
     const {data:current,error:currentError}=await supabaseAdmin.from("profiles").select("id").eq("phone",input.phone).not("phone_verified_at","is",null).limit(2);
     if(profileError||currentError)throw Error("Unavailable");
     if(profile?.phone===input.phone && (owner? id===owner && current?.length===1 && current[0].id===id : current?.length===0 || current?.length===1 && current[0].id===id))
      return reply(request,200,{access_token:data.session.access_token,refresh_token:data.session.refresh_token});
     await client.auth.signOut({scope:"local"});
    }
   }
   return reply(request,401,{error:"Incorrect phone number or password. Use email if your linked number is not verified."});
  }
  const token=request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/)?.[1];
  if(!token)return reply(request,401,{error:"Sign in again."});
  const {data,error}=await publicClient().auth.getUser(token);
  if(error||!data.user)return reply(request,401,{error:"Sign in again."});
  const user=data.user.id;
  const scope=input.action==="send"?"sms":"verify";
  if(!await rate("global:"+scope,60,input.action==="send"?20:120))return limited();
  const phoneKey=await digest("rate:phone:"+input.phone);
  if(input.action==="send"){
   if(!await rate("send-user:"+user,60,1)||!await rate("send-user:"+user+":10m",600,3)||!await rate("send-phone:"+phoneKey,600,3))return limited();
   const {data:owners,error:ownerError}=await supabaseAdmin.from("profiles").select("id").eq("phone",input.phone).not("phone_verified_at","is",null).neq("id",user).limit(1);
   if(ownerError)throw Error("Unavailable");
   if(owners?.length)return reply(request,409,{error:"This number cannot be verified. Contact Kivora support."});
   const challenge=crypto.randomUUID(),code=randomCode();
   const codeHash=await digest("otp:"+user+":"+input.phone+":"+challenge+":"+code);
   const {error:writeError}=await (supabaseAdmin as any).from("mobile_phone_challenges").upsert({user_id:user,phone:input.phone,challenge_id:challenge,code_hash:codeHash,expires_at:new Date(Date.now()+300000).toISOString(),attempts:0},{onConflict:"user_id"});
   if(writeError)throw Error("Unavailable");
   const sent=await sendSMS(input.phone,code+" is your Kivora verification code. Valid 5 mins. Do not share.");
   if(!sent.ok){await (supabaseAdmin as any).from("mobile_phone_challenges").delete().eq("user_id",user).eq("challenge_id",challenge);return reply(request,503,{error:"SMS could not be sent. Try again later."});}
   return reply(request,200,{challenge});
  }
  if(!await rate("verify-user:"+user,600,12))return limited();
  const hash=await digest("otp:"+user+":"+input.phone+":"+input.challenge+":"+input.code);
  const {data:result,error:verifyError}=await (supabaseAdmin as any).rpc("mobile_verify_phone",{p_user:user,p_phone:input.phone,p_challenge:input.challenge,p_hash:hash});
  if(verifyError)throw Error("Unavailable");
  if(result==="ok")return reply(request,200,{ok:true});
  return reply(request,400,{error:result==="incorrect"?"Incorrect verification code.":result==="unavailable"?"This number cannot be verified. Contact support.":"Code expired or attempt limit reached. Request a new code."});
 }catch{return reply(request,503,{error:"Mobile authentication is temporarily unavailable."});}
}

