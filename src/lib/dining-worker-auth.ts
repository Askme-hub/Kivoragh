import {createHash,timingSafeEqual} from "node:crypto";
export function validDiningWorkerAuth(header:string|null,secret:string|undefined){
 if(!secret||secret.length<32||!header||!header.startsWith("Bearer ")||header.length>300)return false;
 const token=header.slice(7);
 const hash=(v:string)=>createHash("sha256").update(v).digest();
 return timingSafeEqual(hash(token),hash(secret));
}
