import { authClient } from "@/lib/auth/client";
import { normalizePhone } from "@/lib/auth/identity";
import { phoneAuthUrl } from "@/lib/auth/phone-login";
import { otpChallenge,validOtp,verificationMessage } from "./model";

type RequestBody={action:"send";phone:string}|{action:"verify";phone:string;challenge:string;code:string};
async function call(userId:string,input:RequestBody):Promise<unknown> {
  if(normalizePhone(input.phone)!==input.phone)throw new Error("Enter a valid Ghana phone number.");
  if(input.action==="verify"&&(!otpChallenge(input.challenge)||!validOtp(input.code)))throw new Error("Enter the six-digit code.");
  const {data,error}=await authClient.getSession();
  if(error||!data.session||data.session.user.id!==userId)throw new Error("Please sign in again.");
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),20_000);
  try {
    const response=await fetch(phoneAuthUrl(),{
      method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json",Authorization:"Bearer "+data.session.access_token},
      body:JSON.stringify(input),signal:controller.signal,
    }).catch(()=>{throw new Error("Could not reach Kivora. Check your connection and try again.");});
    if(!response.ok)throw new Error(verificationMessage(response.status,input.action));
    return await response.json();
  } finally {clearTimeout(timeout);}
}
export async function requestVerification(userId:string,phone:string):Promise<string> {
  const value=await call(userId,{action:"send",phone});
  const challenge=(value as {challenge?:unknown}|null)?.challenge;
  if(!otpChallenge(challenge))throw new Error("Could not confirm that the code was sent.");
  return challenge;
}
export async function confirmVerification(userId:string,phone:string,challenge:string,code:string):Promise<void> {
  const value=await call(userId,{action:"verify",phone,challenge,code});
  if((value as {ok?:unknown}|null)?.ok!==true)throw new Error("Verification was not confirmed.");
}
