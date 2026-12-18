import {createFileRoute} from "@tanstack/react-router";
import {validDiningWorkerAuth} from "@/lib/dining-worker-auth";
export const Route=createFileRoute("/api/public/dining-sms-worker")({
 server:{handlers:{POST:async({request})=>{
  if(process.env.KIVORA_DINING_SMS_WORKER_ENABLED!=="true")return new Response("Unavailable",{status:404});
  if(!validDiningWorkerAuth(request.headers.get("authorization"),process.env.KIVORA_DINING_SMS_WORKER_SECRET))return new Response("Unauthorized",{status:401});
  const {runDiningSmsWorker}=await import("@/lib/dining-sms.server");
  try{const result=await runDiningSmsWorker();return Response.json(result,{headers:{"Cache-Control":"no-store"}});}
  catch{return new Response("Worker unavailable",{status:503});}
 }}}
});
