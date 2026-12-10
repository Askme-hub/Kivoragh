import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
const Id=z.string().uuid();
const Money=z.number().finite().positive().max(1000000000).refine(n=>Math.abs(n*100-Math.round(n*100))<0.00001);
const Shop=z.object({seller_id:Id,quote_id:Id,items:z.array(z.object({product_id:Id,qty:z.number().int().min(1).max(99)})).min(1).max(30)});
const Input=z.object({request_key:Id,address_id:Id,shops:z.array(Shop).min(1).max(10),delivery_name:z.string().trim().min(2).max(100),delivery_phone:z.string().trim().min(9).max(20).regex(/^[0-9+\-\s()]+$/),expected_total:Money});
const Prepared=z.object({group_id:Id,total:Money,already_created:z.boolean()});
function enabled(){return process.env.KIVORA_INSTANT_PICKUP_PAYMENT_ENABLED==="true"&&process.env.KIVORA_GROUPED_CHECKOUT_ENABLED==="true"&&process.env.KIVORA_GROUPED_PAYMENT_ENABLED==="true"&&process.env.KIVORA_GROUPED_RECONCILIATION_ENABLED==="true";}
export const prepareInstantPickupGroup=createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator(input=>Input.parse(input))
 .handler(async({data,context})=>{
 if(!enabled())throw Error("Instant payment connection is not available yet.");
 const ids=data.shops.flatMap(s=>s.items.map(i=>i.product_id));
 if(new Set(data.shops.map(s=>s.seller_id)).size!==data.shops.length||new Set(data.shops.map(s=>s.quote_id)).size!==data.shops.length||new Set(ids).size!==ids.length)throw Error("Duplicate seller, quotation or product.");
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
 const {data:r,error}=await(supabaseAdmin as any).rpc("pickup_server_prepare_instant_group",{_customer_id:context.userId,_request_key:data.request_key,_address_id:data.address_id,_shops:data.shops,_delivery_name:data.delivery_name,_delivery_phone:data.delivery_phone,_expected_total:data.expected_total});
 if(error)throw Error("Checkout preparation not confirmed. Recover the original request before retrying.");
 const v=Prepared.parse(r);
 if(Math.round(v.total*100)!==Math.round(data.expected_total*100))throw Error("Checkout total requires review.");
 return v;
 });
const Recovered=z.discriminatedUnion("found",[z.object({found:z.literal(false)}),z.object({found:z.literal(true),group_id:Id,total:Money})]);
export const recoverInstantPickupGroup=createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator(input=>z.object({request_key:Id}).parse(input))
 .handler(async({data,context})=>{
 const r=await(context.supabase as any).rpc("pickup_recover_instant_group",{_request_key:data.request_key});
 if(r.error)throw Error("Checkout recovery unavailable. Do not create a replacement checkout.");
 return Recovered.parse(r.data);
 });

const Ui=z.object({enabled:z.boolean(),found:z.boolean(),group_id:Id.optional(),first_order_id:Id.optional(),total:Money.optional(),payment_status:z.string().optional(),reserved:z.boolean().optional(),stage:z.string().optional(),start_allowed:z.boolean().optional(),otp_allowed:z.boolean().optional(),otp_attempts_remaining:z.number().int().nonnegative().optional()});
export const getInstantPaymentUi=createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator(input=>z.object({group_id:Id.nullable()}).parse(input))
 .handler(async({data,context})=>{
 const r=await(context.supabase as any).rpc("pickup_instant_payment_ui",{_group_id:data.group_id});
 if(r.error)throw Error("Checkout status unavailable");
 const v=Ui.parse(r.data);
 if(v.found&&(!v.group_id||!v.first_order_id||v.total===undefined||data.group_id&&data.group_id!==v.group_id))throw Error("Invalid checkout status");
 return {...v,enabled:v.enabled&&enabled(),start_allowed:v.start_allowed===true&&enabled(),otp_allowed:v.otp_allowed===true&&enabled()};
 });

const PaidOrder=z.object({order_id:Id,seller_id:Id,payment_status:z.literal("paid")});
const PaidItem=z.object({product_id:Id,seller_id:Id,qty:z.number().int().min(1).max(99),price:z.coerce.number().finite().nonnegative().max(1000000000)});
export const getVerifiedInstantPurchase=createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator(input=>z.object({group_id:Id}).parse(input))
 .handler(async({data,context})=>{
 const db=context.supabase as any;
 const ui=Ui.parse((await db.rpc("pickup_instant_payment_ui",{_group_id:data.group_id})).data);
 if(!ui.found||ui.group_id!==data.group_id||ui.payment_status!=="paid")throw Error("Verified instant checkout required");
 const master=await db.rpc("my_checkout_group_payment",{_group_id:data.group_id});
 if(master.error)throw Error("Purchase unavailable");
 const v=z.object({group_id:Id,payment_status:z.literal("paid"),payment_verified:z.literal(true),order_count:z.number().int().min(1).max(10),orders:z.array(PaidOrder).min(1).max(10)}).parse(master.data);
 if(v.group_id!==data.group_id||v.order_count!==v.orders.length||new Set(v.orders.map(o=>o.order_id)).size!==v.orders.length)throw Error("Purchase mismatch");
 const items=await db.from("order_items").select("order_id,product_id,seller_id,qty,price").in("order_id",v.orders.map(o=>o.order_id));
 if(items.error)throw Error("Purchased items unavailable");
 const rows=z.array(PaidItem.extend({order_id:Id})).min(1).max(300).parse(items.data);
 if(v.orders.some(o=>!rows.some(i=>i.order_id===o.order_id))||rows.some(i=>!v.orders.some(o=>o.order_id===i.order_id&&o.seller_id===i.seller_id))||new Set(rows.map(i=>i.product_id)).size!==rows.length)throw Error("Purchase items mismatch");
 return {group_id:v.group_id,items:rows.map(({order_id,...item})=>item)};
 });
