import {useEffect,useState} from "react";
import {accountClient} from "./catalogue";
import {disablePush} from "./push";

const origin="https://kivoragh.shop";
function requireClient(){if(!accountClient)throw Error("Kivora connection is not configured.");return accountClient;}
export function normalizePhone(raw){
 const match=String(raw).trim().replace(/[\s()-]/g,"").match(/^(?:\+233|233|00233|0)?([235]\d{8})$/);
 return match?"233"+match[1]:"";
}
function emailAddress(value){
 const email=String(value).trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>255||email.endsWith("@phone.kivora.shop"))throw Error("Enter your real email address.");
 return email;
}
export function useMobileAuth(){
 const [state,setState]=useState({user:null,loading:!!accountClient});
 useEffect(()=>{
  if(!accountClient)return;
  let alive=true;
  const {data:{subscription}}=accountClient.auth.onAuthStateChange((_event,session)=>{
   if(alive)setState({user:session?.user??null,loading:false});
  });
  return()=>{alive=false;subscription.unsubscribe()};
 },[]);
 return state;
}
export async function loginEmail(email,password){
 const {error}=await requireClient().auth.signInWithPassword({email:emailAddress(email),password});
 if(error)throw Error(error.code==="email_not_confirmed"?"Confirm your email first, then sign in.":error.status===429?"Too many attempts. Try again later.":"Could not sign in. Check your email and password, or your internet connection.");
}
export async function registerEmail({name,email,phone,password,referral,agree}){
 const cleanName=name.trim(),cleanPhone=normalizePhone(phone);
 if(cleanName.length<2||cleanName.length>80)throw Error("Enter your full name.");
 if(!cleanPhone)throw Error("Enter a valid Ghana phone number.");
 if(password.length<8||new TextEncoder().encode(password).length>72)throw Error("Use a password of at least 8 characters and at most 72 bytes.");
 if(!agree)throw Error("Accept Kivora's terms and privacy policy.");
 const {data,error}=await requireClient().auth.signUp({
  email:emailAddress(email),password,
  options:{emailRedirectTo:origin,data:{display_name:cleanName,phone:cleanPhone,terms_accepted_at:new Date().toISOString(),referral_code:referral.trim().toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,16)}}
 });
 if(error)throw Error(error.status===429?"Too many requests. Try again later.":"Could not create an account. Check your details or try signing in.");
 return {signedIn:!!data.session};
}
export async function resetEmail(email){
 const {error}=await requireClient().auth.resetPasswordForEmail(emailAddress(email),{redirectTo:origin+"/reset-password"});
 if(error)throw Error("Could not request recovery. Please try again later.");
}
export async function logout(){
 // Best-effort unregister before sign-out. Generic alerts and expiring registration limit residual exposure.
 await disablePush().catch(()=>{});
 const {error}=await requireClient().auth.signOut({scope:"local"});
 if(error)throw Error("Could not sign out. Check your connection and retry.");
}
export async function accountDetails(id,signal){
 const client=requireClient();
 const [profile,credit]=await Promise.all([
  client.from("profiles").select("display_name,email,avatar_url,phone,phone_verified_at").eq("id",id).maybeSingle().abortSignal(signal),
  client.from("marketing_wallets").select("promotional_balance").eq("user_id",id).maybeSingle().abortSignal(signal)
 ]);
 return {profile:profile.error?null:profile.data,profileError:!!profile.error,balance:credit.error?null:Number(credit.data?.promotional_balance??0),balanceError:!!credit.error};
}

async function mobileAuth(body,authenticated=false){
 const headers={"Content-Type":"application/json"};
 if(authenticated){
  const {data,error}=await requireClient().auth.getSession();
  if(error||!data.session)throw Error("Sign in again.");
  headers.Authorization="Bearer "+data.session.access_token;
 }
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
 try{
  const response=await fetch(origin+"/api/public/mobile-auth",{method:"POST",headers,body:JSON.stringify(body),signal:controller.signal,credentials:"omit",cache:"no-store"});
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data)throw Error(typeof data?.error==="string"?data.error:"Mobile authentication is unavailable.");
  return data;
 }finally{clearTimeout(timer);}
}
export async function loginCustomer(identifier,password){
 if(identifier.includes("@"))return loginEmail(identifier,password);
 const phone=normalizePhone(identifier);
 if(!phone)throw Error("Enter a valid Ghana phone number or email address.");
 const result=await mobileAuth({action:"login",phone,password});
 if(typeof result.access_token!=="string"||typeof result.refresh_token!=="string")throw Error("Invalid session response.");
 const {error}=await requireClient().auth.setSession({access_token:result.access_token,refresh_token:result.refresh_token});
 if(error)throw Error("Could not start your session. Sign in again.");
}
export async function requestPhoneCode(raw){
 const phone=normalizePhone(raw);
 if(!phone)throw Error("Enter a valid Ghana phone number.");
 const {challenge}=await mobileAuth({action:"send",phone},true);
 if(typeof challenge!=="string")throw Error("Invalid verification response.");
 return {challenge,phone};
}
export async function verifyPhoneCode({phone,challenge,code}){
 if(!/^\d{6}$/.test(code))throw Error("Enter the six-digit code.");
 const result=await mobileAuth({action:"verify",phone,challenge,code},true);
 if(result.ok!==true)throw Error("Could not verify your phone.");
}

function registrationDetails({name,phone,password,referral,agree}){
 const cleanName=name.trim(),cleanPhone=normalizePhone(phone);
 if(cleanName.length<2||cleanName.length>80)throw Error("Enter your full name.");
 if(!cleanPhone)throw Error("Enter a valid Ghana phone number.");
 if(password.length<8||new TextEncoder().encode(password).length>72)throw Error("Use a password of at least 8 characters and at most 72 bytes.");
 if(!agree)throw Error("Accept Kivora's terms and privacy policy.");
 return {name:cleanName,phone:cleanPhone,password,referral_code:(referral||"").trim().toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,16),agree:true};
}
export async function requestRegistrationCode(details){
 requireClient();
 const {phone}=registrationDetails(details);
 const {challenge}=await mobileAuth({action:"signup_send",phone});
 if(typeof challenge!=="string"||!/^[0-9a-f-]{36}$/i.test(challenge))throw Error("Invalid registration response.");
 return {phone,challenge};
}
export async function registerPhone(details,challenge,code){
 const client=requireClient(),input=registrationDetails(details);
 if(!challenge||input.phone!==challenge.phone)throw Error("Request a new SMS code for this number.");
 if(!/^\d{6}$/.test(code))throw Error("Enter the six-digit code.");
 const result=await mobileAuth({action:"signup_finish",...input,challenge:challenge.challenge,code});
 if(typeof result.access_token!=="string"||typeof result.refresh_token!=="string")throw Error("Invalid session response. Try signing in.");
 const {error}=await client.auth.setSession({access_token:result.access_token,refresh_token:result.refresh_token});
 if(error)throw Error("Account may have been created. Try signing in.");
 return {signedIn:true};
}

export async function requestRecoveryCode(raw){
 const phone=normalizePhone(raw);
 if(!phone)throw Error("Enter a valid Ghana phone number.");
 const {challenge}=await mobileAuth({action:"recovery_send",phone});
 if(typeof challenge!=="string"||!/^[0-9a-f-]{36}$/i.test(challenge))throw Error("Invalid recovery response.");
 return {phone,challenge};
}
export async function resetPhonePassword(raw,challenge,code,password,confirm){
 const phone=normalizePhone(raw);
 if(!challenge||phone!==challenge.phone)throw Error("Request a new SMS code for this number.");
 if(!/^\d{6}$/.test(code))throw Error("Enter the six-digit code.");
 if(password.length<8||new TextEncoder().encode(password).length>72)throw Error("Use at least 8 characters and at most 72 bytes.");
 if(password!==confirm)throw Error("Passwords do not match.");
 const result=await mobileAuth({action:"recovery_finish",phone,challenge:challenge.challenge,code,password});
 if(result.ok!==true)throw Error("Could not confirm the password reset. Try signing in or request a new code.");
}
