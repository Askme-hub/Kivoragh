// Native checkout boundary. All order writes and provider calls are server-only.
// New starts are gated; an existing attempt can be reconciled even when the gate is off.
import {createClient} from "@supabase/supabase-js";
import {supabaseAdmin} from "@/integrations/supabase/client.server";
import {originAllowed} from "./mobile-auth.server";
import {Input,isTerminal,paymentReference,sameMoney,verifiedFailure,verifiedPhone,pilotLimit,type MobileQuote,type AttemptState} from "./mobile-payment-model";
import {priceOnlineOrder,createPendingOnlineOrder,type OnlineOrderInput} from "./online-order.server";
import {moolreCollect,moolreStatus,type MoolreChannel} from "./moolre.server";
import {isMatchingMoolrePayment} from "./moolre-verification";
import {finalizePaidOrder} from "./paid-order.server";
import {GHANA_REGIONS,resolveRegionalDelivery} from "./regional-delivery";
import {z} from "zod";

type Attempt={id:string;user_id:string;request_key:string;state:AttemptState;amount:number;channel:MoolreChannel;payer:string;otp_attempts:number;updated_at:string};
type Order={id:string;user_id:string;total:number;store_credit_applied:number|null;payment_reference:string|null;payment_status:string;payment_method:string;status:string};
const db=()=>supabaseAdmin as any; // New private tables are installed by the SQL migration.
const orderFields="id,user_id,total,store_credit_applied,payment_reference,payment_status,payment_method,status";
const attemptFields="id,user_id,request_key,state,amount,channel,payer,otp_attempts,updated_at";
class PublicError extends Error {constructor(message:string,public status=409){super(message);}}
function headers(request:Request){
  const h=new Headers({"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"});
  const origin=request.headers.get("origin")||"";
  if(originAllowed(origin)){h.set("Access-Control-Allow-Origin",origin);h.set("Access-Control-Allow-Headers","content-type, authorization");h.set("Access-Control-Allow-Methods","POST, OPTIONS");}
  return h;
}
function reply(request:Request,status:number,body:object){return new Response(JSON.stringify(body),{status,headers:headers(request)});}
export function options(request:Request){return originAllowed(request.headers.get("origin")||"")?new Response(null,{status:204,headers:headers(request)}):reply(request,403,{error:"Origin not allowed."});}
async function readBody(request:Request){
  if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")||!request.body)throw new PublicError("Invalid request.",400);
  const reader=request.body.getReader(),decoder=new TextDecoder();let size=0,body="";
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768){await reader.cancel();throw new PublicError("Invalid request.",400);}body+=decoder.decode(value,{stream:true});}return JSON.parse(body+decoder.decode());}
  finally{reader.releaseLock();}
}
function client(token:string){
  const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_PUBLISHABLE_KEY;
  if(!url||!key)throw Error("Unavailable");
  return createClient(url,key,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
}
async function rate(bucket:string,seconds:number,limit:number){
  const {data,error}=await db().rpc("mobile_auth_rate_hit",{p_bucket:"payment:"+bucket,p_seconds:seconds,p_limit:limit});
  if(error)throw Error("Unavailable");
  if(data!==true)throw new PublicError("Too many payment requests. Wait before checking again.",429);
}
async function gate(user:string){
  const {data,error}=await db().from("mobile_payment_config").select("enabled,pilot_user_id,pilot_max_total,pilot_started_at,pilot_expires_at").eq("id",1).maybeSingle();
  const credentials=!!(process.env.MOOLRE_API_USER&&process.env.MOOLRE_PUBKEY&&process.env.MOOLRE_ACCOUNT_NUMBER&&process.env.MOOLRE_WALLET_SECRET);
  const limit=!error?pilotLimit(data,user):null;
  return {ready:!error&&typeof data?.enabled==="boolean",enabled:limit!==null&&credentials,limit,startedAt:limit!==null?data.pilot_started_at:null};
}
async function requireGate(user:string,amount?:number){
  const g=await gate(user);
  if(!g.enabled||g.limit===null)throw new PublicError("Live mobile payments are not enabled for this account.",503);
  if(amount!==undefined&&(!Number.isFinite(amount)||amount<=0||amount>g.limit))throw new PublicError("This total exceeds the live test limit.");
  return g;
}
async function pilotSpent(user:string,startedAt:string){
  const result=await db().from("mobile_payment_attempts").select("id").eq("user_id",user).gte("created_at",startedAt).limit(1);
  if(result.error)throw Error("Pilot allowance unavailable");
  return !!result.data?.length;
}
async function phoneFor(user:string){
  const {data,error}=await supabaseAdmin.from("profiles").select("phone,phone_verified_at").eq("id",user).maybeSingle();
  if(error)throw Error("Profile unavailable");
  return verifiedPhone(data?.phone,data?.phone_verified_at);
}
async function attempt(user:string,id:string):Promise<Attempt>{
  const {data,error}=await db().from("mobile_payment_attempts").select(attemptFields).eq("user_id",user).eq("id",id).maybeSingle();
  if(error)throw Error("Attempt unavailable");
  if(!data)throw new PublicError("Payment not found.",404);
  return data;
}
async function byKey(user:string,key:string):Promise<Attempt|null>{
  const {data,error}=await db().from("mobile_payment_attempts").select(attemptFields).eq("user_id",user).eq("request_key",key).maybeSingle();
  if(error)throw Error("Attempt unavailable");return data??null;
}
async function recoverable(user:string):Promise<Attempt|null>{
  const {data,error}=await db().from("mobile_payment_attempts").select(attemptFields).eq("user_id",user).is("acknowledged_at",null).limit(1).maybeSingle();
  if(error)throw Error("Attempt unavailable");return data??null;
}
async function transition(a:Attempt,state:AttemptState,extra:object={}):Promise<Attempt|null>{
  const {data,error}=await db().from("mobile_payment_attempts").update({state,updated_at:new Date().toISOString(),...extra})
    .eq("id",a.id).eq("user_id",a.user_id).eq("state",a.state).eq("otp_attempts",a.otp_attempts).select(attemptFields).maybeSingle();
  if(error)throw Error("Attempt update unavailable");return data??null;
}
async function orderFor(a:Attempt):Promise<Order|null>{
  const {data,error}=await supabaseAdmin.from("orders").select(orderFields).eq("id",a.id).eq("user_id",a.user_id).maybeSingle();
  if(error)throw Error("Order unavailable");return data;
}
function matchesOrder(a:Attempt,o:Order){
  return o.id===a.id&&o.user_id===a.user_id&&o.payment_reference===paymentReference(a.id)&&o.payment_method==="online"&&sameMoney(Number(o.total),Number(a.amount))&&Number(o.store_credit_applied??0)===0;
}
function view(a:Attempt|null){
  if(!a)return null;
  return {id:a.id,state:a.state,amount:Number(a.amount),channel:a.channel,otp_remaining:Math.max(0,3-a.otp_attempts),order_id:a.state==="paid"||a.state==="failed"?a.id:null};
}
async function ensureNoPriorPayment(user:string,auth:ReturnType<typeof client>){
  const grouped=await auth.rpc("pickup_instant_payment_ui",{_group_id:null});
  if(grouped.error||typeof grouped.data?.found!=="boolean")throw new PublicError("Previous payment status could not be verified. Check your orders first.");
  if(grouped.data.found)throw new PublicError("Resolve your existing checkout on the website before placing another order.");
  const pending=await db().rpc("ordinary_payment_blocks_mobile",{_user_id:user});
  if(pending.error||typeof pending.data!=="boolean")throw Error("Order unavailable");
  if(pending.data)throw new PublicError("Check the unfinished payment in My orders before placing another order.");
}
const Address=z.object({id:z.string().uuid(),user_id:z.string().uuid(),full_name:z.string().trim().min(2).max(100),phone:z.string().trim().min(7).max(20).regex(/^[0-9+\-\s()]+$/),region:z.string(),city:z.string().trim().min(2).max(80),address:z.string().trim().min(5).max(500),notes:z.string().max(500).nullable(),delivery_type:z.literal("door"),latitude:z.number().finite().min(-90).max(90).nullable(),longitude:z.number().finite().min(-180).max(180).nullable(),updated_at:z.string()});
async function prepare(user:string,q:MobileQuote):Promise<{input:OnlineOrderInput;total:number;shipping:number;date:string|null;sellerId:string}>{
  const ids=q.items.map(i=>i.product_id);
  if(new Set(ids).size!==ids.length)throw new PublicError("Duplicate cart items.",400);
  const [address,products]=await Promise.all([
    supabaseAdmin.from("addresses").select("id,user_id,full_name,phone,region,city,address,notes,delivery_type,latitude,longitude,updated_at").eq("id",q.address_id).eq("user_id",user).maybeSingle(),
    supabaseAdmin.from("products").select("id,seller_id,product_type,approval_status").in("id",ids),
  ]);
  if(address.error||products.error)throw Error("Checkout unavailable");
  const parsed=Address.safeParse(address.data);
  if(!parsed.success||parsed.data.updated_at!==q.address_updated_at||!GHANA_REGIONS.some(r=>r===parsed.data.region))throw new PublicError("Your saved address changed or is incomplete. Return to delivery.");
  const a=parsed.data;
  if(!products.data||products.data.length!==ids.length||products.data.some(p=>p.product_type!=="marketplace"||p.approval_status!=="approved"||!p.seller_id||p.seller_id===user)||new Set(products.data.map(p=>p.seller_id)).size!==1)throw new PublicError("Choose approved marketplace items from one other seller.");
  const seller=await supabaseAdmin.from("seller_profiles").select("status,pickup_enabled,pickup_station").eq("user_id",products.data[0].seller_id!).maybeSingle();
  if(seller.error)throw Error("Seller unavailable");
  if(seller.data?.status!=="approved")throw new PublicError("Seller is no longer available.");
  if(q.method==="pickup"&&(!seller.data.pickup_enabled||!seller.data.pickup_station||seller.data.pickup_station!==q.pickup_station))throw new PublicError("The seller's pickup location changed. Review delivery.");
  const input:OnlineOrderInput={
    items:q.items.map(i=>({product_id:i.product_id,qty:i.qty,price:i.price,name:"Item"})),
    expected_order_total:q.expected_total,
    delivery:{name:a.full_name,phone:a.phone,region:a.region,city:a.city,address:a.address,notes:a.notes??"",delivery_type:q.method,pickup_station:q.method==="pickup"?seller.data.pickup_station??"": "",latitude:q.method==="door"?a.latitude:null,longitude:q.method==="door"?a.longitude:null}
  };
  try{
    const sellerId=products.data[0].seller_id!;
    const priced=await priceOnlineOrder(user,input,sellerId);
    if(priced.foodOrderDetails||!sameMoney(priced.total,q.expected_total))throw Error("Quote changed");
    return {input,total:Math.round(priced.total*100)/100,shipping:Math.round(priced.shipping*100)/100,date:priced.estimatedDate,sellerId};
  }catch{throw new PublicError("Price, stock or delivery changed. Refresh the cart and delivery before paying.");}
}

// Informational COD pre-check; it performs no order writes or provider calls.
// Door COD's final risk/tier checks must remain at the existing order boundary.
// Collection uses the seller's own shop only (validated by prepare).
async function codPreview(user:string,auth:ReturnType<typeof client>,q:Awaited<ReturnType<typeof prepare>>){
  const unavailable=(reason:string)=>({status:"unavailable",reason});
  const passed=(reason:string)=>({status:"precheck_passed",reason});
  if(q.input.delivery.delivery_type==="pickup")return passed("Seller shop pickup is selected. Collection eligibility is confirmed when placing an order.");
  const {delivery}=q.input;
  const [seller,regional,minimum,open]=await Promise.all([
    supabaseAdmin.from("seller_profiles").select("store_region").eq("user_id",q.sellerId).maybeSingle(),
    db().from("seller_regional_delivery").select("seller_id,region,delivery_enabled,delivery_fee,delivery_days,cod_enabled").eq("seller_id",q.sellerId),
    auth.rpc("cod_public_minimum_order"),
    supabaseAdmin.from("orders").select("id",{count:"exact",head:true}).eq("user_id",user).eq("payment_method","cod").in("status",["placed","processing","shipped"]),
  ]);
  const min=Number(minimum.data);
  if(seller.error||!seller.data||regional.error||minimum.error||minimum.data==null||!Number.isFinite(min)||min<10||min>200||open.error||open.count===null)return unavailable("Pay on Delivery policy could not be verified. Refresh checkout.");
  if((seller.data.store_region??"").trim().toLowerCase()!==delivery.region.trim().toLowerCase())return unavailable("Pay on Delivery is limited to sellers in your delivery region.");
  const rate=resolveRegionalDelivery((regional.data??[]).map((r:any)=>({...r,delivery_fee:Number(r.delivery_fee)})),q.sellerId,delivery.region);
  if(rate.mode==="unavailable"||(rate.mode==="configured"&&!rate.rate.cod_enabled))return unavailable("The seller does not offer Pay on Delivery in your selected region.");
  if(Math.round(q.total*100)<Math.round(min*100))return unavailable("Minimum Pay on Delivery total: GH₵ "+min.toFixed(2)+".");
  if(open.count>=3)return unavailable("Receive your existing Pay on Delivery orders before ordering more.");
  const {normalizeGhanaPhone}=await import("./sms.server");
  const {isPhoneVerified}=await import("./phone-otp.functions");
  const phone=normalizeGhanaPhone(delivery.phone);
  if(!phone||!(await isPhoneVerified(supabaseAdmin,user,phone)))return unavailable("Verify your delivery phone number before using Pay on Delivery.");
  return passed("Regional, minimum-total and phone checks passed. Customer risk and order limits must still be verified when placing an order.");
}

const collectionFields="order_id,order_number,amount";
const Receipt=z.object({order_id:z.string().uuid(),order_number:z.string().min(1).max(80),amount:z.number().positive().max(100)});
async function collectionReceipt(user:string,key?:string){
  if(key){
    const exact=await db().from("mobile_collection_receipts").select(collectionFields).eq("user_id",user).eq("request_key",key).maybeSingle();
    if(exact.error)throw Error("Collection receipt unavailable");
    if(exact.data)return Receipt.parse(exact.data);
  }
  const r=await db().from("mobile_collection_receipts").select(collectionFields).eq("user_id",user).is("acknowledged_at",null).maybeSingle();
  if(r.error)throw Error("Collection receipt unavailable");
  return r.data?Receipt.parse(r.data):null;
}
async function collectionAvailability(user:string){
  try{
    const [config,receipt,momo]=await Promise.all([
      db().from("mobile_collection_config").select("enabled,pilot_user_id,pilot_max_total,pilot_started_at,pilot_expires_at").eq("id",1).maybeSingle(),
      collectionReceipt(user),db().from("mobile_payment_config").select("enabled").eq("id",1).maybeSingle(),
    ]);
    if(config.error||!config.data||momo.error||!momo.data)throw Error("Collection unavailable");
    const limit=pilotLimit(config.data,user);
    const spent=limit!==null?await db().from("mobile_collection_receipts").select("order_id").eq("user_id",user).gte("created_at",config.data.pilot_started_at).limit(1):null;
    if(spent?.error)throw Error("Collection unavailable");
    return {ready:true,enabled:limit!==null&&!receipt&&!spent?.data?.length&&momo.data.enabled===false,limit,receipt};
  }catch{return {ready:false,enabled:false,limit:null,receipt:null};}
}
async function placeCollection(user:string,auth:ReturnType<typeof client>,q:MobileQuote,key:string){
  const original=await collectionReceipt(user,key);
  if(original)return original;
  const g=await collectionAvailability(user);
  if(!g.enabled||g.limit===null||q.expected_total>g.limit)throw new PublicError("Pay on Collection is not available for this test.",503);
  const grouped=await auth.rpc("pickup_instant_payment_ui",{_group_id:null});
  if(grouped.error||grouped.data?.found!==false)throw new PublicError("Check the existing grouped checkout on the website first.");
  if(q.method!=="pickup")throw new PublicError("Choose seller shop pickup.");
  const priced=await prepare(user,q);
  if(priced.shipping!==0)throw new PublicError("Collection total changed. Review checkout.");
  const items=priced.input.items.map(i=>({product_id:i.product_id,qty:i.qty})).sort((a,b)=>String(a.product_id).localeCompare(String(b.product_id)));
  const {data,error}=await db().rpc("mobile_place_shop_collection",{_customer_id:user,_request_key:key,_items:items,_delivery:priced.input.delivery,_expected_total:priced.total});
  if(error)throw new PublicError("Collection not confirmed. Check My Orders or recover this request before retrying.");
  const receipt=Receipt.parse(data);
  if(data.already_created===false){
    try{const {notifyShopCollection}=await import("./shop-collection-notifications.server");await notifyShopCollection(receipt.order_id);}catch{console.warn("Collection notification dispatch failed",receipt.order_id);}
  }
  return receipt;
}

async function collect(a:Attempt,otp?:string){
  const o=await orderFor(a);
  if(!o||!matchesOrder(a,o)||o.payment_status!=="pending"||o.status!=="pending_payment"){await transition(a,"review");return attempt(a.user_id,a.id);}
  // No blind retries: a timeout or an unrecognized provider reply is ambiguous.
  try{
    await requireGate(a.user_id,Number(a.amount));
    if(await phoneFor(a.user_id)!==a.payer)throw Error("Verified phone changed");
    const result=await moolreCollect({channel:a.channel,payer:a.payer,amount:Number(a.amount),externalref:paymentReference(a.id),otpcode:otp});
    const next=result.next==="otp"&&a.otp_attempts<3?"otp":result.next==="prompt"?"prompt":"review";
    await transition(a,next);
  }catch{await transition(a,"review");}
  return attempt(a.user_id,a.id);
}
async function start(user:string,auth:ReturnType<typeof client>,q:MobileQuote,key:string,channel:MoolreChannel){
  const g=await requireGate(user);
  const existing=await byKey(user,key)??await recoverable(user);
  if(existing)return existing;
  const payer=await phoneFor(user);
  if(!payer)throw new PublicError("Verify your Kivora phone number before paying.");
  await ensureNoPriorPayment(user,auth);
  const quote=await prepare(user,q);
  await requireGate(user,quote.total);
  if(await pilotSpent(user,g.startedAt))throw new PublicError("The single live test attempt has already been used. Contact Kivora.");
  // The unique partial index is the durable cross-device start claim.
  const result=await db().from("mobile_payment_attempts").insert({user_id:user,request_key:key,amount:quote.total,channel,payer}).select(attemptFields).single();
  if(result.error||!result.data){
    const original=await byKey(user,key)??await recoverable(user);
    if(original)return original;
    throw Error("Payment claim unavailable");
  }
  let a=result.data as Attempt;
  try{
    await requireGate(user,Number(a.amount));
    await ensureNoPriorPayment(user,auth);
    const created=await createPendingOnlineOrder(user,quote.input,a.id,quote.sellerId);
    if(created.order.id!==a.id||!sameMoney(created.total,Number(a.amount)))throw Error("Order mismatch");
    const prepared=await supabaseAdmin.from("orders").update({payment_reference:paymentReference(a.id),payment_method:"online"}).eq("id",a.id).eq("user_id",user).eq("status","pending_payment").eq("payment_status","pending").is("payment_reference",null).select("id").maybeSingle();
    if(prepared.error||prepared.data?.id!==a.id)throw Error("Cannot reserve reference");
    const claimed=await transition(a,"collecting");
    if(!claimed)return attempt(user,a.id);
    a=claimed;
    return await collect(a);
  }catch{
    // If no reference or order was ever created, there was no provider call.
    // Do not discard an existing order or unlock an uncertain collection.
    const o=await orderFor(a).catch(()=>undefined);
    if(a.state==="preparing"&&o===null)await transition(a,"aborted");
    else await transition(a,"review");
    return attempt(user,a.id);
  }
}
async function submitOtp(user:string,id:string,code:string){
  const a=await attempt(user,id);
  await requireGate(user,Number(a.amount));
  if(a.state!=="otp"||a.otp_attempts>=3)return a;
  if(await phoneFor(user)!==a.payer)throw new PublicError("The verified phone changed. Check this payment with support.");
  const claimed=await transition(a,"otp_submitting",{otp_attempts:a.otp_attempts+1});
  return claimed?collect(claimed,code):attempt(user,id);
}
async function acknowledge(user:string,id:string){
  const a=await attempt(user,id);
  if(!isTerminal(a.state))throw new PublicError("Check payment status before closing this payment.");
  const {data,error}=await db().from("mobile_payment_attempts").update({acknowledged_at:new Date().toISOString()}).eq("id",id).eq("user_id",user).eq("state",a.state).select("id").maybeSingle();
  if(error||data?.id!==id)throw Error("Acknowledgment unavailable");
  return {acknowledged:true};
}
async function reconcile(user:string,id:string){
  const a=await attempt(user,id);
  if(isTerminal(a.state))return a;
  const o=await orderFor(a);
  if(!o||!matchesOrder(a,o))return a;
  if(o.payment_status==="paid"){
    await transition(a,o.status==="cancelled"?"review":"paid");return attempt(user,id);
  }
  // No new provider request can originate from status reconciliation.
  const s=await moolreStatus(paymentReference(a.id));
  if(s.txstatus===1){
    if(!isMatchingMoolrePayment(s,{reference:paymentReference(a.id),amountGhs:Number(a.amount)})){await transition(a,"review");return attempt(user,id);}
    const outcome=await finalizePaidOrder(a.id,paymentReference(a.id),Number(a.amount));
    const current=await orderFor(a);
    await transition(a,(outcome==="finalized"||outcome==="already_paid")&&current?.payment_status==="paid"&&current.status!=="cancelled"?"paid":"review");
  }else if(verifiedFailure(s,paymentReference(a.id),Number(a.amount))&&["prompt","review"].includes(a.state)){
    const changed=await supabaseAdmin.from("orders").update({payment_status:"failed"}).eq("id",a.id).eq("user_id",user).eq("payment_reference",paymentReference(a.id)).eq("status","pending_payment").eq("payment_status","pending").select("id").maybeSingle();
    if(changed.error)throw Error("Payment status unavailable");
    const latest=await orderFor(a);
    if(latest?.payment_status==="failed"&&latest.status==="pending_payment")await transition(a,"failed");
    else if(latest?.payment_status==="paid"&&latest.status!=="cancelled")await transition(a,"paid");
    else await transition(a,"review");
  }else if(o.status==="cancelled"||s.txstatus!==0||(["collecting","otp_submitting"].includes(a.state)&&Date.now()-Date.parse(a.updated_at)>120000)){
    // Do not open a new collection even if a provider call may have timed out.
    if(a.state!=="preparing")await transition(a,"review");
  }
  return attempt(user,id);
}
export async function handleMobilePayment(request:Request){
  const origin=request.headers.get("origin");
  if(origin&&!originAllowed(origin))return reply(request,403,{error:"Origin not allowed."});
  let input;
  try{input=Input.safeParse(await readBody(request));}catch{return reply(request,400,{error:"Invalid request."});}
  if(!input.success)return reply(request,400,{error:"Invalid request."});
  const token=request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/)?.[1];
  if(!token)return reply(request,401,{error:"Sign in again."});
  try{
    const auth=client(token),identity=await auth.auth.getUser(token);
    if(identity.error||!identity.data.user)return reply(request,401,{error:"Sign in again."});
    const user=identity.data.user.id,action=input.data;
    const starting=action.action==="start"||action.action==="collection_place";
    await rate("user:"+user+":"+action.action,starting?600:60,starting?3:action.action==="otp"?6:30);
    await rate("global:"+action.action,60,starting?20:300);
    if(action.action==="availability"){
      const g=await gate(user);
      const spent=g.enabled&&g.startedAt?await pilotSpent(user,g.startedAt):false;
      // Never expose the allowlisted customer or private pilot window.
      return reply(request,200,{ready:g.ready,enabled:g.enabled&&!spent,pilot_limit:g.limit,phone:await phoneFor(user),attempt:view(await recoverable(user)),collection:await collectionAvailability(user)});
    }
    if(action.action==="quote"){
      const q=await prepare(user,action.quote);
      const cod=await codPreview(user,auth,q).catch(()=>({status:"unavailable",reason:"Pay on Delivery policy could not be verified. Refresh checkout."}));
      return reply(request,200,{total:q.total,shipping:q.shipping,date:q.date,cod});
    }
    if(action.action==="collection_place")return reply(request,200,{receipt:await placeCollection(user,auth,action.quote,action.request_key)});
    if(action.action==="collection_acknowledge"){
      const {data,error}=await db().rpc("mobile_acknowledge_shop_collection",{_customer_id:user,_order_id:action.order_id});
      if(error||data!==true)throw new PublicError("Collection receipt not found.");
      return reply(request,200,{acknowledged:true});
    }
    if(action.action==="acknowledge")return reply(request,200,await acknowledge(user,action.attempt_id));
    const a=action.action==="start"?await start(user,auth,action.quote,action.request_key,action.channel):action.action==="otp"?await submitOtp(user,action.attempt_id,action.code):await reconcile(user,action.attempt_id);
    return reply(request,200,{attempt:view(a)});
  }catch(e){
    if(e instanceof PublicError)return reply(request,e.status,{error:e.message});
    return reply(request,503,{error:"Payment could not be confirmed. Check the existing payment before trying again."});
  }
}
