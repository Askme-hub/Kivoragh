import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
const table=z.object({token:z.string().uuid(),slug:z.string().min(1).max(200)});
const line=z.object({product_id:z.string().uuid(),qty:z.number().int().min(1).max(10),unit_price:z.number().finite().positive().max(1000),choice_ids:z.array(z.string().uuid()).max(100)});
const input=z.discriminatedUnion("action",[
 table.extend({action:z.literal("availability")}),
 table.extend({action:z.literal("options"),product:z.string().uuid()}),
 table.extend({action:z.literal("quote"),product:z.string().uuid(),choices:z.array(z.string().uuid()).max(100)}),
 table.extend({action:z.literal("submit"),id:z.string().uuid(),secret:z.string().uuid(),name:z.string().trim().min(2).max(80).regex(/^[^\x00-\x1f\x7f]+$/),phone:z.string().regex(/^233\d{9}$/),items:z.array(line).min(1).max(12)}),
 z.object({action:z.literal("status"),id:z.string().uuid(),secret:z.string().uuid()}),
]);
export const diningDirectAction=createServerFn({method:"POST"}).inputValidator(v=>input.parse(v)).handler(async({data})=>{
 if(data.action!=="status"&&(process.env.KIVORA_DINING_ORDERING_ENABLED!=="true"||process.env.KIVORA_DINING_DIRECT_ENABLED!=="true"))return {ok:false,refused:true,value:null};
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
 const db=supabaseAdmin as any;
 let result:any;
 if(data.action==="status")result=await db.rpc("dine_in_direct_status",{_id:data.id,_secret:data.secret});
 else {
  const args={_token:data.token,_slug:data.slug};
  if(data.action==="availability"){
   result=await db.rpc("dine_in_direct_table",args);
   return {ok:!result.error,refused:false,value:!result.error&&Array.isArray(result.data)&&result.data.length===1};
  }
  if(data.action==="options")result=await db.rpc("dine_in_direct_options",{...args,_product:data.product});
  else if(data.action==="quote")result=await db.rpc("dine_in_direct_quote",{...args,_product:data.product,_choices:data.choices});
  else result=await db.rpc("dine_in_direct_submit",{...args,_id:data.id,_secret:data.secret,_name:data.name,_phone:data.phone,_items:data.items});
 }
 return result.error?{ok:false,refused:result.error.code==="P0001",value:null}:{ok:true,refused:false,value:result.data};
});
