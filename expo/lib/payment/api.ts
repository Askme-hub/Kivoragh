import {authClient} from "@/lib/auth/client";
import {SITE_URL} from "@/lib/config";
import {parseAttempt,parseCollectionReceipt,parseAvailability,parseQuote,type NativeQuote,type Network} from "./model";
function url(){return (process.env.EXPO_PUBLIC_LOVABLE_API_URL||SITE_URL).replace(/\/+$/,"")+"/api/public/mobile-payment";}
async function request(userId:string,body:object){
  const {data,error}=await authClient.getSession();
  if(error||!data.session||data.session.user.id!==userId)throw Error("Sign in again to check payment.");
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30_000);
  try{
    const response=await fetch(url(),{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json",Authorization:"Bearer "+data.session.access_token},body:JSON.stringify(body),signal:controller.signal});
    const result=await response.json();
    if(!response.ok)throw Error(typeof result?.error==="string"&&result.error.length<220?result.error:"Payment confirmation unavailable. Check the existing payment.");
    return result;
  }finally{clearTimeout(timer);}
}
export async function availability(userId:string){return parseAvailability(await request(userId,{action:"availability"}));}
export async function verifyQuote(userId:string,quote:NativeQuote){return parseQuote(await request(userId,{action:"quote",quote}),quote.expected_total);}
export async function startPayment(userId:string,quote:NativeQuote,channel:Network,request_key:string){return parseAttempt((await request(userId,{action:"start",quote,channel,request_key})).attempt);}
export async function checkPayment(userId:string,attempt_id:string){const a=parseAttempt((await request(userId,{action:"status",attempt_id})).attempt);if(a.id!==attempt_id)throw Error("Payment mismatch.");return a;}
export async function submitPaymentCode(userId:string,attempt_id:string,code:string){const a=parseAttempt((await request(userId,{action:"otp",attempt_id,code})).attempt);if(a.id!==attempt_id)throw Error("Payment mismatch.");return a;}

export async function acknowledgePayment(userId:string,attempt_id:string){const result=await request(userId,{action:"acknowledge",attempt_id});if(result?.acknowledged!==true)throw Error("Could not confirm payment acknowledgment.");}

export async function placeCollection(userId:string,quote:NativeQuote,request_key:string){return parseCollectionReceipt((await request(userId,{action:"collection_place",quote,request_key})).receipt);}
export async function acknowledgeCollection(userId:string,order_id:string){const result=await request(userId,{action:"collection_acknowledge",order_id});if(result?.acknowledged!==true)throw Error("Could not acknowledge your order.");}
