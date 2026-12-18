import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
const cred=z.object({token:z.string().uuid(),slug:z.string().min(1).max(200),secret:z.string().uuid()});
const line=z.object({product_id:z.string().uuid(),qty:z.number().int().min(1).max(10),unit_price:z.number().finite().positive().max(1000),choice_ids:z.array(z.string().uuid()).max(100)});
const input=z.discriminatedUnion("action",[
 cred.extend({action:z.literal("options"),product:z.string().uuid()}),
 cred.extend({action:z.literal("quote"),product:z.string().uuid(),choices:z.array(z.string().uuid()).max(100)}),
 cred.extend({action:z.literal("submit"),request:z.string().uuid(),items:z.array(line).min(1).max(12)}),
 cred.extend({action:z.literal("bill")}),
]);
export const diningLiveAction=createServerFn({method:"POST"}).inputValidator(v=>input.parse(v)).handler(async({data})=>{
 if(process.env.KIVORA_DINING_ORDERING_ENABLED!=="true")return {ok:false,refused:true};
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
 const db=supabaseAdmin as any;
 const args={_token:data.token,_slug:data.slug,_secret:data.secret};
 const result=data.action==="options"?await db.rpc("dine_in_live_meal_options",{...args,_product:data.product}):
 data.action==="quote"?await db.rpc("dine_in_live_meal_quote",{...args,_product:data.product,_choices:data.choices}):
 data.action==="submit"?await db.rpc("dine_in_submit_live_order",{...args,_request_id:data.request,_items:data.items}):
 await db.rpc("dine_in_live_request_cash_bill",args);
 // Only definitive database refusal may release a pending idempotency key.
 if(result.error)return {ok:false,refused:result.error.code==="P0001"};
 if(data.action==="submit"){
  try{const {dispatchDiningSmsForGuest}=await import("./dining-sms.server");await dispatchDiningSmsForGuest(data);}catch{/* committed order remains authoritative */}
 }
 return {ok:true,value:result.data};
});
