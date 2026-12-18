import {supabaseAdmin} from "@/integrations/supabase/client.server";
import {moolreDiningStatus} from "./moolre.server";
import {verifiedDiningEvidence} from "./dining-payment-verification";
/** Status only. Never starts or retries a debit. Unknown evidence remains unresolved. */
export async function reconcileDiningPayment(reference:string){
 if(process.env.KIVORA_DINING_MOMO_RECONCILIATION_ENABLED!=="true"||!/^KVD-[a-f0-9]{32}$/.test(reference))return "disabled";
 const db=supabaseAdmin as any;
 const {data:intent,error}=await db.rpc("dine_in_momo_intent_for_service",{_reference:reference});
 if(error||!intent)return "unresolved";
 if(intent.state==="prepared")return "unresolved";
 const status=await moolreDiningStatus(reference);
 const evidence=verifiedDiningEvidence(status,reference,intent.collection_amount);
 if(!evidence)return "unresolved";
 const {data,error:writeError}=await db.rpc("dine_in_momo_record_verified",{_reference:reference,_observed_reference:evidence.reference,_amount:evidence.amountGhs,_currency:"GHS",_account_matches:true,_status:evidence.status,_transaction_id:evidence.transactionId});
 if(!writeError&&typeof data==="string"){
  try{const {dispatchDiningSms}=await import("./dining-sms.server");await dispatchDiningSms(intent.seller_id,intent.visit_id);}catch{/* verified settlement remains authoritative */}
 }
 return writeError||typeof data!=="string"?"unresolved":data;
}
