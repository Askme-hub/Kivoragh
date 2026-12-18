import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
const cred=z.object({token:z.string().uuid(),slug:z.string().min(1).max(200),secret:z.string().uuid()});
const payer=z.object({payer:z.string().regex(/^0[0-9]{9}$/),channel:z.enum(["MTN","TELECEL","AT"])});
const amount=z.number().finite().min(0).max(1110).refine(n=>Math.abs(n*100-Math.round(n*100))<0.00001);
const input=z.discriminatedUnion("action",[
 cred.extend({action:z.literal("quote")}),
 cred.extend({action:z.literal("status")}),
 cred.merge(payer).extend({action:z.literal("start"),fee:amount,total:amount}),
 cred.merge(payer).extend({action:z.literal("otp"),otp:z.string().regex(/^\d{4,10}$/)}),
]);
export const diningMomoAction=createServerFn({method:"POST"}).inputValidator((v)=>input.parse(v)).handler(async({data})=>{
 const {runDiningMomoAction}=await import("./dining-momo-transport.server");
 return runDiningMomoAction(data);
});
