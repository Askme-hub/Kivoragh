import {Capacitor,registerPlugin} from "@capacitor/core";
import {App} from "@capacitor/app";
import {accountClient} from "./catalogue";
import {secureSessionAvailable} from "./secure-session";
const browser=registerPlugin("Browser");
const redirect="https://kivoragh.shop/mobile-auth/callback";
const enabled=import.meta.env.VITE_KIVORA_NATIVE_OAUTH==="true";
export function socialReady(){return enabled&&!!accountClient&&secureSessionAvailable&&Capacitor.getPlatform()==="android"&&Capacitor.isPluginAvailable("Browser")}
let pending=null,handling=false;
export function cancelSocial(){if(!handling)pending=null}
export async function beginSocial(provider){
 if(!socialReady())throw Error("Social login is not activated in this build.");
 if(!["google","apple"].includes(provider))throw Error("Unsupported provider.");
 if(pending&&Date.now()<pending.expires)throw Error("Finish or cancel the existing sign-in first.");
 const {data:current,error:sessionError}=await accountClient.auth.getSession();
 if(sessionError||current.session)throw Error("Sign out before starting social sign-in.");
 pending={expires:Date.now()+600000};
 try{
  const {data,error}=await accountClient.auth.signInWithOAuth({provider,options:{redirectTo:redirect,skipBrowserRedirect:true}});
  if(error||!data?.url)throw Error("Provider unavailable. Check Kivora's authentication configuration.");
  const url=new URL(data.url);
  const expected=new URL(import.meta.env.VITE_KIVORA_SUPABASE_URL);
  if(url.origin!==expected.origin||url.protocol!=="https:"||url.pathname!=="/auth/v1/authorize")throw Error("Unexpected authentication URL.");
  await browser.open({url:url.href});
 }catch(e){pending=null;throw e}
}
export function installSocialCallback(onError){
 let disposed=false,handle;
 async function receive(raw){
  if(disposed||!pending||handling||Date.now()>pending.expires)return;
  let url;try{url=new URL(raw)}catch{return}
  if(url.origin!=="https://kivoragh.shop"||url.pathname!=="/mobile-auth/callback"||url.hash||url.username||url.password)return;
  handling=true;pending=null;
  try{
   if(url.searchParams.has("error"))throw Error("Social sign-in was cancelled or rejected.");
   const codes=url.searchParams.getAll("code");
   if(codes.length!==1||!codes[0]||codes[0].length>2048)throw Error("Invalid sign-in callback.");
   const {data:current,error:sessionError}=await accountClient.auth.getSession();
   if(sessionError||current.session)throw Error("Account changed. Start again.");
   const {data,error}=await accountClient.auth.exchangeCodeForSession(codes[0]);
   if(error||!data.session)throw Error("Could not complete social sign-in. Start again.");
  }catch(e){if(!disposed)onError(e.message)}
  finally{handling=false;try{await browser.close()}catch{}}
 }
 if(socialReady())App.addListener("appUrlOpen",event=>void receive(event.url)).then(h=>{if(disposed)void h.remove();else handle=h}).catch(()=>onError("Could not register social login callback."));
 return ()=>{disposed=true;pending=null;if(handle)void handle.remove()};
}
