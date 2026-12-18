import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
const cred=z.object({token:z.string().uuid(),slug:z.string().min(1).max(200),secret:z.string().uuid()});
const input=z.discriminatedUnion("action",[
 cred.extend({action:z.literal("status")}),cred.extend({action:z.literal("revoke")}),
 cred.extend({action:z.literal("start"),phone:z.string().regex(/^0[0-9]{9}$/)}),
 cred.extend({action:z.literal("verify"),code:z.string().regex(/^[0-9]{6}$/)}),
]);
export const diningSmsAction=createServerFn({method:"POST"}).inputValidator(v=>input.parse(v)).handler(async({data})=>{
 const {runDiningSms}=await import("./dining-sms.server");return runDiningSms(data);
});
export const diningOwnerSmsDrain=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const {dispatchDiningSms}=await import("./dining-sms.server");
 try{await dispatchDiningSms(context.userId,null);}catch{/* no order failure */}
 return {ok:true};
});
