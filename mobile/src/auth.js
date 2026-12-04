import {useEffect,useState} from "react";
import {accountClient} from "./catalogue";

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
