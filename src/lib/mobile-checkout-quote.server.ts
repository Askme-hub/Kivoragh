import {z} from "zod";
import {supabaseAdmin} from "@/integrations/supabase/client.server";
import {options,origins,publicClient,rate,readBody,reply} from "./mobile-auth.server";
import {prepareOnlineOrder} from "./online-order.server";
import {validStorefrontPrice} from "./pricing";
export {options};
const items=z.array(z.object({product_id:z.string().uuid(),qty:z.number().int().min(1).max(99)})).min(1).max(40)
 .refine(rows=>new Set(rows.map(x=>x.product_id.toLowerCase())).size===rows.length);
const schema=z.discriminatedUnion("action",[
 z.object({action:z.literal("options"),items}),
 z.object({action:z.literal("quote"),items,address_id:z.string().uuid(),delivery_type:z.enum(["door","pickup"]),pickup_station:z.string().max(200).optional(),coupon_code:z.string().trim().regex(/^[A-Za-z0-9-]{1,50}$/).optional(),credit_amount:z.number().finite().min(0).max(1000000000).optional(),scheduled_for:z.string().datetime().optional()})
]);
export async function handleQuote(request:Request){
 const origin=request.headers.get("origin");
 if(origin&&!origins.has(origin))return reply(request,403,{error:"Origin not allowed"});
 const token=request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/)?.[1];
 if(!token)return reply(request,401,{error:"Sign in again."});
 try{
  const {data,error}=await publicClient().auth.getUser(token);
  if(error||!data.user)return reply(request,401,{error:"Sign in again."});
  const user=data.user.id;
  if(!await rate("global:mobile-quote",60,120)||!await rate("mobile-quote:"+user,60,12))return reply(request,429,{error:"Too many requests. Try again shortly."});
  let parsed;try{parsed=schema.safeParse(await readBody(request))}catch{return reply(request,400,{error:"Invalid checkout request."})}
  if(!parsed.success)return reply(request,400,{error:"Invalid checkout request."});
  const input=parsed.data,ids=input.items.map(x=>x.product_id);
  const {data:rows,error:rowError}=await supabaseAdmin.from("storefront_product_prices").select("id,name,price,regular_price,price_status,promotion_ends_at,stock,approval_status,seller_id").in("id",ids);
  if(rowError||rows?.length!==ids.length||input.items.some(i=>{const p=rows?.find(r=>r.id===i.product_id);return !p||p.approval_status!=="approved"||!validStorefrontPrice(p)||p.stock<i.qty}))return reply(request,409,{error:"Product price or stock unavailable. Review your cart."});
  const sellerIds=[...new Set((rows??[]).map(r=>r.seller_id).filter((x):x is string=>typeof x==="string"))];
  const {data:sellers,error:sellerError}=sellerIds.length?await supabaseAdmin.from("seller_profiles").select("user_id,shop_name,status,pickup_enabled,pickup_station,pickup_region,pickup_fee,store_region,deliver_all_regions").in("user_id",sellerIds):{data:[],error:null};
  if(sellerError||sellers?.length!==sellerIds.length||sellers?.some(s=>s.status!=="approved"))return reply(request,409,{error:"Seller delivery options unavailable."});
  if(input.action==="options"){
   const pickup=sellerIds.length===1&&rows?.every(r=>r.seller_id===sellerIds[0])?(sellers??[]).filter(s=>s.pickup_enabled&&s.pickup_station).map(s=>({station:s.pickup_station,region:s.pickup_region,shop:s.shop_name,fee:s.pickup_fee??10})):[];
   return reply(request,200,{pickup});
  }
  // Obtain only the caller's saved address. Do not accept arbitrary identity, prices or totals.
  const {data:address,error:addressError}=await supabaseAdmin.from("addresses").select("full_name,phone,region,city,address,notes,latitude,longitude").eq("id",input.address_id).eq("user_id",user).maybeSingle();
  if(addressError||!address)return reply(request,404,{error:"Select a saved delivery address."});
  if(input.delivery_type==="pickup"&&(!input.pickup_station||sellerIds.length!==1||!rows?.every(r=>r.seller_id===sellerIds[0])||!(sellers??[]).some(s=>s.pickup_enabled&&s.pickup_station===input.pickup_station)))return reply(request,400,{error:"Select an available pickup station."});
  let prepared:Awaited<ReturnType<typeof prepareOnlineOrder>>;
  try{
   prepared=await prepareOnlineOrder(user,{items:input.items.map(i=>({...i,name:"Product",price:0})),delivery:{name:address.full_name,phone:address.phone,region:address.region,city:address.city,address:address.address,notes:address.notes??"",delivery_type:input.delivery_type,pickup_station:input.pickup_station,latitude:address.latitude,longitude:address.longitude},coupon_code:input.coupon_code,food_order:input.scheduled_for?{scheduled_for:input.scheduled_for}:undefined});
  }catch(e){
   // Expose only recognized validation errors; internal DB/provider errors stay private.
   const msg=e instanceof Error?e.message:"";
   const safe=/^(Invalid cart total|Invalid delivery location pin|Food orders must contain|This food seller|Choose a (valid scheduled|scheduled time|time at least)|Please select the pickup station|Invalid coupon code|This coupon|Minimum spend of GH₵|You can't use your own shop's coupon|Pickup requires|Pickup station is no longer available|Product pricing unavailable|Only [0-9]+ unit)/.test(msg);
   return reply(request,409,{error:safe?msg.slice(0,250):"Could not verify your checkout. Review stock, delivery and coupon details."});
  }
  const {data:wallet,error:walletError}=await supabaseAdmin.from("marketing_wallets").select("promotional_balance").eq("user_id",user).maybeSingle();
  if(walletError)return reply(request,503,{error:"Could not check store credit."});
  const balance=Number(wallet?.promotional_balance??0);
  if(!Number.isFinite(balance)||balance<0)return reply(request,503,{error:"Store credit unavailable."});
  const credit=Math.round(Math.min(balance,prepared.total,input.credit_amount??0)*100)/100;
  const round=(n:number)=>Math.round(n*100)/100;
  const codRegionEligible=sellerIds.length>0&&(sellers??[]).every(s=>s.deliver_all_regions||s.store_region===address.region);
  return reply(request,200,{items:prepared.data.items.map(i=>({id:i.product_id,name:i.name,price:i.price,qty:i.qty})),subtotal:round(prepared.itemsTotal),shipping:round(prepared.shipping),discount:round(prepared.discount),total:round(prepared.total),creditBalance:balance,estimatedCredit:credit,estimatedDue:round(Math.max(0,prepared.total-credit)),codRegionEligible,food:!!prepared.foodOrderDetails,quotedAt:new Date().toISOString()});
 }catch{return reply(request,503,{error:"Checkout preview temporarily unavailable."})}
}
