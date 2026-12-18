import {supabaseAdmin} from "@/integrations/supabase/client.server";
import {smsSafe} from "./allowed-origins";
// Best effort, only for the first committed creation.
export async function notifyShopCollection(orderId:string){
  try{
    const {data:order,error:readError}=await supabaseAdmin.from("orders").select("id,user_id,order_number,total,delivery_phone,pickup_station,delivery_name").eq("id",orderId).single();
    if(readError||!order)throw Error("Collection notification order unavailable");
    const {data:items,error:itemsError}=await supabaseAdmin.from("order_items").select("seller_id,name,qty").eq("order_id",order.id);
    if(itemsError||!items?.length)throw Error("Collection notification items unavailable");
    const sellerIds=[...new Set(items.map(i=>i.seller_id).filter(Boolean))] as string[];
    const {data:sellers,error:sellerError}=await supabaseAdmin.from("seller_profiles").select("user_id,phone,shop_name").in("user_id",sellerIds);
    if(sellerError)throw sellerError;
    const {trySendSMS,normalizeGhanaPhone}=await import("./sms.server");
    const total=Number(order.total).toFixed(2);
    const location=smsSafe(order.pickup_station,120);
    const ref=order.order_number;
    const names=(sellers??[]).map(s=>smsSafe(s.shop_name,60)).join(", ");
    const itemLines=items.map(i=>`${i.qty} x ${smsSafe(i.name,40)}`).join(", ").slice(0,160);
    const tasks:PromiseLike<unknown>[]=[
      supabaseAdmin.from("inbox_messages").insert({user_id:order.user_id,title:`Order #${ref} placed`,body:`Your Pay on Collection order is confirmed. Pay GHS ${total} directly to the seller at ${location}. Generate your collection code only after receiving and paying for your items.`})
    ];
    if(order.delivery_phone&&normalizeGhanaPhone(order.delivery_phone))tasks.push(trySendSMS(order.delivery_phone,`KIVORA GH: Order #${ref} placed. Shop: ${names}. Pay GHS ${total} at collection. Location: ${location}. No online payment required. Open My Orders for details.`));
    for(const seller of sellers??[]){
      tasks.push(supabaseAdmin.from("inbox_messages").insert({user_id:seller.user_id,title:`New collection order #${ref}`,body:`Prepare ${itemLines}. Collect GHS ${total} directly at your shop. Confirm handover with the customer's code in Seller Hub.`}));
      if(seller.phone&&normalizeGhanaPhone(seller.phone))tasks.push(trySendSMS(seller.phone,`KIVORA GH: New Pay on Collection order #${ref}. ${itemLines}. Collect GHS ${total} at your shop. Confirm with the customer's code in Seller Hub.`));
    }
    const outcomes=await Promise.allSettled(tasks);
    if(outcomes.some(o=>o.status==="rejected"||(o.status==="fulfilled"&&o.value&&typeof o.value==="object"&&"error" in o.value&&o.value.error)))console.warn("Some collection notifications failed",order.id);
    const {flushPushNotifications}=await import("./push.server");
    await flushPushNotifications();
  }catch(error){console.warn("Collection notification dispatch failed",orderId);}
}
