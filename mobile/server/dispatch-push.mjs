// Run only on a trusted Node 22+ server with secrets injected by the host.
// Schedule once per minute. Never run this from the APK or expose its environment.
import {createSign} from "node:crypto";
const env=process.env;
const db=env.SUPABASE_URL,service=env.SUPABASE_SERVICE_ROLE_KEY;
const raw=env.KIVORA_FCM_SERVICE_ACCOUNT_JSON;
if(!db||!service||!raw)throw Error("Missing server configuration");
const account=JSON.parse(raw);
if(!/^[a-z0-9-]+$/.test(account.project_id)||!account.client_email||!account.private_key)throw Error("Invalid FCM configuration");
const b64=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
async function oauth(){
 const now=Math.floor(Date.now()/1000),claims={iss:account.client_email,scope:"https://www.googleapis.com/auth/firebase.messaging",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600};
 const unsigned=b64({alg:"RS256",typ:"JWT"})+"."+b64(claims);
 const assertion=unsigned+"."+createSign("RSA-SHA256").update(unsigned).sign(account.private_key,"base64url");
 const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion}),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error("FCM authorization failed");const data=await r.json();if(typeof data.access_token!=="string")throw Error("FCM authorization failed");return data.access_token;
}
async function rpc(name,body={}){
 const r=await fetch(new URL("/rest/v1/rpc/"+name,db),{method:"POST",headers:{apikey:service,Authorization:"Bearer "+service,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error("Push queue operation failed: "+r.status);
 const text=await r.text();return text?JSON.parse(text):null;
}
const access=await oauth();
const jobs=await rpc("claim_mobile_push_jobs");
let accepted=0,failed=0;
await Promise.allSettled((jobs??[]).map(async job=>{
 let outcome="retry";
 try{
  // Generic payload only: no customer names, amounts, message bodies, order IDs or private links.
  const r=await fetch("https://fcm.googleapis.com/v1/projects/"+account.project_id+"/messages:send",{method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},body:JSON.stringify({message:{token:job.token,notification:{title:"Kivora",body:"You have a new update. Open Kivora to view it."},android:{ttl:"300s",priority:"normal",notification:{tag:"kivora-update",visibility:"PRIVATE"}}}}),signal:AbortSignal.timeout(15000)});
  if(r.ok){outcome="sent";accepted++}else{
   const error=await r.json().catch(()=>null);
   if(error?.error?.details?.some(x=>x["@type"]==="type.googleapis.com/google.firebase.fcm.v1.FcmError"&&x.errorCode==="UNREGISTERED"))outcome="unregistered";
   failed++;
  }
 }catch{failed++}
 await rpc("finish_mobile_push_job",{p_job:job.job_id,p_lease:job.lease_id,p_outcome:outcome,p_token:job.token});
}));
console.log("Push batch complete:",{claimed:jobs?.length??0,accepted,failed});
