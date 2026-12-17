import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {classifyOrdinaryStatus,ordinaryMoolreReference,type PaymentReview,type ReviewEventKind} from "./ordinary-payment-review-model";

async function admin(context:{userId:string;supabase:any}){
  const result=await context.supabase.rpc("has_role",{_user_id:context.userId,_role:"admin"});
  if(result.error||result.data!==true)throw Error("Forbidden");
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any; // Additive SQL is installed by the database owner.
}
async function orderFor(db:any,id:string){
  const allowed=await db.rpc("ordinary_cancelled_reviewable",{_order_id:id});
  if(allowed.error||allowed.data!==true)throw Error("Order requires another reconciliation workflow, or migration is missing.");
  const {data,error}=await db.from("orders").select("id,order_number,created_at,status,payment_status,payment_reference,payment_method,total,store_credit_applied").eq("id",id).maybeSingle();
  if(error||!data||data.status!=="cancelled"||data.payment_method!=="online"||!data.payment_reference)throw Error("Order is no longer eligible for review.");
  const amount=Math.round((Number(data.total)-Number(data.store_credit_applied??0))*100)/100;
  if(!Number.isFinite(amount)||amount<=0)throw Error("Invalid external payment amount.");
  return {id:data.id as string,reference:data.payment_reference as string,amount};
}
async function append(db:any,actor:string,o:{id:string;reference:string;amount:number},kind:ReviewEventKind,note:string,evidenceReference:string|null=null){
  const result=await db.rpc("admin_ordinary_payment_event",{_actor:actor,_order_id:o.id,_reference:o.reference,_amount:o.amount,_kind:kind,_evidence_reference:evidenceReference,_note:note});
  if(result.error||typeof result.data!=="string")throw Error("Could not record the review. Refresh the order before retrying.");
  return result.data as string;
}
// Use an authenticated POST for the private search result. It changes no state.
export type AdminReviewListResult={ok:true;reviews:PaymentReview[]}|{ok:false;code:string;message:string};
export const getAdminPaymentReviews=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
  .inputValidator((input:unknown)=>{
    const parsed=z.object({orderNumber:z.string().trim().max(60)}).strict().safeParse(input);
    return parsed.success?{valid:true as const,orderNumber:parsed.data.orderNumber}:{valid:false as const};
  })
  .handler(async ({context,data}):Promise<AdminReviewListResult>=>{
    if(!data.valid)return {ok:false,code:"REVIEW_INPUT",message:"Payment review search request was invalid."};
    let db:any;
    try{db=await admin(context);}catch{
      return {ok:false,code:"REVIEW_ADMIN",message:"The signed-in administrator could not be verified. Sign in to Admin again."};
    }
    try{
      const result=await db.rpc("admin_ordinary_payment_reviews",{_actor:context.userId,_order_number:data.orderNumber});
      if(result.error){
        const code=typeof result.error.code==="string"&&/^[A-Z0-9]{5,10}$/.test(result.error.code)?result.error.code:"RPC";
        // Only a bounded error code is exposed; never leak SQL or payment data.
        console.warn("Admin payment review list",{code});
        return {ok:false,code:"REVIEW_DB_"+code,message:"The payment review database request was refused or unavailable."};
      }
      const rows=typeof result.data==="string"?JSON.parse(result.data):result.data;
      if(!Array.isArray(rows))return {ok:false,code:"REVIEW_RESPONSE",message:"The payment review database returned an unexpected response."};
      return {ok:true,reviews:rows as PaymentReview[]};
    }catch{
      return {ok:false,code:"REVIEW_CONNECTION",message:"The payment review database could not be reached or read."};
    }
  });
export const verifyAdminOrdinaryPayment=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
  .inputValidator((input:unknown)=>z.object({orderId:z.string().uuid()}).strict().parse(input))
  .handler(async ({context,data})=>{
    const db=await admin(context),o=await orderFor(db,data.orderId);
    if(!ordinaryMoolreReference(o.id,o.reference))throw Error("Reference requires manual provider review.");
    const limit=await db.rpc("mobile_auth_rate_hit",{p_bucket:"admin-ordinary-payment:"+o.id,p_seconds:60,p_limit:3});
    if(limit.error||limit.data!==true)throw Error("Please wait before checking this order again.");
    const {moolreStatus}=await import("./moolre.server");
    let outcome:"provider_failed"|"provider_paid"|"provider_unresolved"="provider_unresolved";
    let note="The provider did not return a definitive matching status. No payment status changed.";
    try { outcome=classifyOrdinaryStatus(await moolreStatus(o.reference),o.reference,o.amount); } catch { /* timeout is not failure */ }
    if(outcome==="provider_failed")note="Moolre confirmed failure for the exact reference and external amount.";
    if(outcome==="provider_paid")note="Moolre confirmed collection for the exact reference and external amount. Cancelled order requires refund review.";
    const id=await append(db,context.userId,o,outcome,note);
    if(outcome==="provider_paid"){
      const {finalizePaidOrder}=await import("./paid-order.server");
      // Reuse the existing verified cancellation/refund review path. Never issue refunds here.
      try {await finalizePaidOrder(o.id,o.reference,o.amount);} catch {return {status:"provider_paid" as const,message:"Verified collection recorded. Order reconciliation requires support review; do not fulfill or retry.",eventId:id};}
      return {status:outcome,message:"Verified collection recorded. Review the cancelled order for refund; no refund was issued.",eventId:id};
    }
    return {status:outcome,message:note,eventId:id};
  });
export const recordAdminPaymentEvidence=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
  .inputValidator((input:unknown)=>z.object({orderId:z.string().uuid(),evidenceReference:z.string().trim().min(3).max(240),note:z.string().trim().min(3).max(1000)}).strict().parse(input))
  .handler(async ({context,data})=>{
    const db=await admin(context),o=await orderFor(db,data.orderId);
    const id=await append(db,context.userId,o,"support_evidence",data.note,data.evidenceReference);
    return {eventId:id,message:"Evidence saved. This does not change the payment status or release checkout protection."};
  });
