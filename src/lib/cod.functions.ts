import { estimatedDeliveryDate, resolveRegionalDelivery, type RegionalDelivery } from "./regional-delivery";
import { classifyCodDenial } from "./cod-notice";
import { validStorefrontPrice } from "./pricing";
import { doorDeliveryFee, normalizeZones, zoneForRegion } from "./delivery-zones";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { smsSafe } from "./allowed-origins";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const ItemSchema = z.object({
  product_id: z.string().uuid().nullable().optional(),
  name: z.string().min(1).max(500),
  price: z.number().min(0),
  old_price: z.number().nullable().optional(),
  image_url: z.string().max(2000).nullable().optional(),
  qty: z.number().int().min(1).max(99),
});

const DeliverySchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(7).max(20).regex(/^[0-9+\-\s()]+$/),
  region: z.string().trim().min(2).max(80),
  city: z.string().trim().min(2).max(80),
  address: z.string().trim().min(5).max(500),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
  delivery_type: z.enum(["door", "pickup"]).default("door"),
  pickup_station: z.string().trim().max(200).optional().or(z.literal("")),
  latitude:z.number().finite().min(-90).max(90).nullable().optional(),
  longitude:z.number().finite().min(-180).max(180).nullable().optional(),
});

/**
 * Place a Pay-on-Delivery order. No online payment is taken now — the buyer
 * pays cash/MoMo to the courier when the product is delivered. The seller is
 * credited by the existing delivery trigger once the item is marked delivered.
 */
export const placeCODOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        items: z.array(ItemSchema).min(1).max(100),
        collection_request_key: z.string().uuid().optional(),
        delivery: DeliverySchema,
        coupon_code: z.string().trim().max(50).optional(),
    expected_order_total: z.number().finite().min(0).max(1000000000).optional(),
        use_store_credit: z.boolean().optional().default(false),
        store_credit_amount: z.number().min(0).max(1000000000).optional(),
        food_order: z.object({ scheduled_for: z.string().datetime().nullable().optional() }).optional(),
      })
      .parse(input)
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const ids=[...new Set(data.items.map(i=>i.product_id).filter((id):id is string=>!!id))];
    if(ids.length){
      const {data:owned,error:ownershipError}=await supabaseAdmin.from("products").select("id").eq("seller_id",userId).in("id",ids).limit(1);
      if(ownershipError)throw Error("Could not verify product ownership. Please retry.");
      if(owned?.length)throw Error("You cannot purchase products from your own shop.");
    }
    const collection=data.delivery.delivery_type==="pickup";
    if(collection){
      if(data.use_store_credit||data.coupon_code)throw Error("Pay on Collection currently supports orders without coupons or Store Credit.");
      if(!data.collection_request_key||data.expected_order_total===undefined)throw Error("Collection request missing. Return to checkout.");
      const items=data.items.map(i=>({product_id:i.product_id,qty:i.qty})).sort((a,b)=>String(a.product_id).localeCompare(String(b.product_id)));
      const {data:result,error}=await (supabaseAdmin as any).rpc("create_shop_collection_order",{_customer_id:userId,_request_key:data.collection_request_key,_items:items,_delivery:{...data.delivery,...(data.food_order?.scheduled_for?{scheduled_for:data.food_order.scheduled_for}:{})},_expected_total:data.expected_order_total});
      if(error||!result?.success||!result.order_id||!result.order_number)throw Error(error?.message??"Collection order not confirmed. Check My Orders before retrying.");
      // Notifications are best-effort and must never invalidate a committed order.
      // An idempotent replay must not send duplicate messages.
      if(result.already_created===false){
        try{
          const {data:order,error:readError}=await supabaseAdmin.from("orders").select("id,user_id,order_number,total,delivery_phone,pickup_station,delivery_name").eq("id",result.order_id).single();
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
        }catch(error){console.warn("Collection notification dispatch failed",result.order_id);}
      }
      return {order_id:result.order_id as string,order_number:result.order_number as string,store_credit_applied:0,amount_due:data.expected_order_total,paid_with_store_credit:false};
    }
    // 1) Phone must be SMS-verified for door COD only
    const { normalizeGhanaPhone: norm } = await import("./sms.server");
    const { isPhoneVerified } = await import("./phone-otp.functions");
    const normPhone = norm(data.delivery.phone);
    if (!normPhone) throw new Error("Enter a valid Ghana phone number");
    if (!(await isPhoneVerified(supabaseAdmin, userId, normPhone)))
      throw new Error("Please verify your phone number with the SMS code first.");

    // 2) Limit open COD orders per buyer
    if(!collection){
    const { count: openCount } = await supabaseAdmin
      .from("orders").select("id", { count: "exact", head: true })
      .eq("user_id", userId).eq("payment_method", "cod")
      .in("status", ["placed", "processing", "shipped"]);
    if ((openCount ?? 0) >= 3)
      throw new Error("COD_LIMIT_ACTIVE");
    }

    // 3) Re-price every item from the database (never trust client prices)
    if (data.items.some((i) => !i.product_id) || new Set(data.items.map(i=>i.product_id)).size !== data.items.length) throw new Error("Invalid or duplicate cart item");
    const { data: dbProds, error: productError } = await supabaseAdmin
      .from("storefront_product_prices").select("id, name, price, old_price, image_url, stock, approval_status, regular_price, price_status, promotion_ends_at")
      .in("id", data.items.map((i) => i.product_id!) );
    if(productError)throw new Error("Could not verify product prices. Please try again.");
    const pmap = new Map((dbProds ?? []).map((p) => [p.id, p]));
    data.items = data.items.map((i) => {
      const p = pmap.get(i.product_id!);
      if (!p || p.approval_status !== "approved") throw new Error(`${i.name} is no longer available`);
      if(!validStorefrontPrice(p))throw new Error("Product pricing unavailable. Please return to your cart.");
      if (p.stock < i.qty) throw new Error(`Only ${p.stock} unit(s) left for ${p.name}`);
      const price=p.price;
      if(data.expected_order_total!==undefined&&Math.round(price*100)!==Math.round(i.price*100))throw new Error("Product prices changed. Please return to your cart and review the updated prices.");
      return { ...i, name: p.name, price, old_price: p.old_price, image_url: p.image_url };
    });

    // 3b) COD only when every shop is in the buyer's delivery region
    if(!collection){
      const { data: sp, error: spError } = await supabaseAdmin.from("products").select("seller_id").in("id", data.items.map((i) => i.product_id!));
      if(spError||sp?.length!==data.items.length)throw new Error("Could not verify seller eligibility");
      const sids = [...new Set((sp ?? []).map((p: any) => p.seller_id).filter(Boolean))] as string[];
      if (sids.length > 0) {
        const { data: shops, error: shopsError } = await supabaseAdmin.from("seller_profiles").select("shop_name, store_region, deliver_all_regions").in("user_id", sids);
        if(shopsError||shops?.length!==sids.length)throw new Error("Could not verify Pay on Delivery eligibility");
        const far = (shops ?? []).filter((s: any) => (s.store_region ?? "").trim().toLowerCase() !== data.delivery.region.trim().toLowerCase());
        if (far.length > 0)
          throw new Error(`Pay on Delivery is only available for shops in ${data.delivery.region}. ${far.map((s: any) => s.shop_name).join(", ")} ships from another region — please pay online.`);
      }
    }

    // Validate food seller ownership, opening hours and scheduling on the server.
    const { validateFoodCheckout, saveFoodOrderDetails } = await import("./food-orders.server");
    const foodOrderDetails = await validateFoodCheckout(supabaseAdmin, data.items, data.delivery, data.food_order);

    if(collection&&foodOrderDetails)throw Error("Food orders require online payment for shop pickup.");
    // Server-side totals (never trust the client)
    const itemsTotal = data.items.reduce((a, i) => a + i.price * i.qty, 0);
    const itemCount = data.items.reduce((a, i) => a + i.qty, 0);

    // Delivery fee comes from the sellers' store settings
    const { data: zoneRows, error: zonesError } = await supabaseAdmin.from("delivery_zones").select("*").order("sort");
    if(zonesError)throw new Error("Could not verify delivery fees");
    const zones = normalizeZones(zoneRows);
    const productIds = data.items.map((i) => i.product_id).filter(Boolean) as string[];
    const validPoint=(lat:unknown,lng:unknown)=>typeof lat==="number"&&typeof lng==="number"&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?{lat,lng}:null;
    let destination=data.delivery.delivery_type==="door"?validPoint(data.delivery.latitude,data.delivery.longitude):null;
    if(data.delivery.delivery_type==="door"&&(data.delivery.latitude!=null||data.delivery.longitude!=null)&&!destination)throw new Error("Invalid delivery location pin");
    let estimatedDate:string|null=null;
    let shipping = data.delivery.delivery_type === "pickup" ? 10 : itemsTotal >= 150 ? 0 : zoneForRegion(data.delivery.region, zones).fee;
    if (productIds.length > 0) {
      const { data: prods, error: sellerLookupError } = await supabaseAdmin
        .from("products")
        .select("seller_id")
        .in("id", productIds);
      if(sellerLookupError)throw new Error("Could not verify delivery sellers");
      const sellerIds = [...new Set((prods ?? []).map((p) => p.seller_id).filter(Boolean))] as string[];
      if(data.delivery.delivery_type==="pickup"&&(sellerIds.length!==1||prods?.length!==productIds.length||prods?.some(p=>!p.seller_id)))throw new Error("Pickup requires products from one seller. Choose door delivery or separate your cart.");
      if (sellerIds.length > 0) {
        const { data: sellers, error: deliveryError } = await supabaseAdmin
          .from("seller_profiles")
          .select("user_id, status, door_delivery_fee, pickup_enabled, pickup_fee, pickup_station, pickup_latitude, pickup_longitude")
          .in("user_id", sellerIds);
        if(deliveryError||sellers?.length!==sellerIds.length)throw new Error("Could not verify seller delivery settings");
        if (sellers && sellers.length > 0) {
          if (data.delivery.delivery_type === "pickup") {
            const seller=sellers[0];
            if(seller.status!=="approved"||seller.user_id===userId||!seller.pickup_enabled||!seller.pickup_station||seller.pickup_station!==data.delivery.pickup_station)throw new Error("Pickup station is no longer available. Choose a valid station.");
            shipping=Number(seller.pickup_fee??10);
            destination=validPoint(seller.pickup_latitude,seller.pickup_longitude);
          } else {
            const regional = await (supabaseAdmin as any).from("seller_regional_delivery").select("seller_id,region,delivery_enabled,delivery_fee,delivery_days,cod_enabled").in("seller_id",sellerIds);
            if(regional.error)throw Error("Could not verify regional delivery prices");
            const rates:RegionalDelivery[]=(regional.data??[]).map((r:RegionalDelivery)=>({...r,delivery_fee:Number(r.delivery_fee)}));
            const configuredDays:number[]=[];
            shipping=sellers.reduce((sum,s)=>{
              const q=resolveRegionalDelivery(rates,s.user_id,data.delivery.region);
              if(q.mode==="unavailable")throw Error("Seller does not deliver to the selected region");
              if(q.mode==="configured"&&!q.rate.cod_enabled)throw Error("Seller does not offer Pay on Delivery in this region");
              if(q.mode==="configured")configuredDays.push(q.rate.delivery_days);
              return sum+(q.mode==="configured"?q.rate.delivery_fee:doorDeliveryFee(data.delivery.region,[Number(s.door_delivery_fee??0)],zones));
            },0);
            if(!foodOrderDetails&&configuredDays.length===sellers.length&&configuredDays.length>0)estimatedDate=estimatedDeliveryDate(Math.max(...configuredDays));
          }
        }
      }
    }
    // Coupon discount is always recomputed server-side
    let discount = 0;
    if (data.coupon_code) {
      const { computeCouponDiscount } = await import("./coupons.functions");
      const res = await computeCouponDiscount(data.coupon_code, data.items, userId);
      if (!res.valid) throw new Error(res.message);
      discount = res.discount;
    }
    const total = Math.max(0, itemsTotal + shipping - discount);
    if(!Number.isFinite(shipping)||shipping<0||!Number.isFinite(total))throw new Error("Invalid delivery total");
    if(!collection){
    const policy=await(context.supabase as any).rpc("cod_public_minimum_order");
    const minimum=Number(policy.data);
    if(policy.error||policy.data==null||!Number.isFinite(minimum)||minimum<10||minimum>200)throw Error("COD_LIMIT_RESTRICTED");
    if(Math.round(total*100)<Math.round(minimum*100))throw Error("COD_LIMIT_MINIMUM:"+minimum.toFixed(2));
    }
    if(data.expected_order_total!==undefined&&Math.round(total*100)!==Math.round(data.expected_order_total*100))throw new Error("Order total changed. Review your cart and delivery fees before confirming.");
if (total <= 0) throw new Error("Invalid cart total");

    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .insert({
        user_id: userId,
        total,
        item_count: itemCount,
        status: "placed",
        payment_status: "pending",
        payment_method: "cod",
        delivery_name: data.delivery.name,
        delivery_phone: data.delivery.phone,
        delivery_region: data.delivery.region,
        delivery_city: data.delivery.city,
        delivery_address: data.delivery.address,
        delivery_notes: data.delivery.notes || null,
        delivery_type: data.delivery.delivery_type,
        pickup_station: data.delivery.pickup_station || null,
        destination_latitude:destination?.lat??null,
        destination_longitude:destination?.lng??null,
        shipping_fee: shipping,
        estimated_delivery_date: estimatedDate,
        delivery_zone: data.delivery.delivery_type === "pickup" ? null : zoneForRegion(data.delivery.region, zones).id,
        discount,
        coupon_code: data.coupon_code ? data.coupon_code.trim().toUpperCase() : null,
      })
      .select()
      .single();
    if (error) {
      const denial=classifyCodDenial(error.message);
      if(denial)throw new Error(denial.kind==="minimum" ? "COD_LIMIT_MINIMUM:"+denial.limit : denial.kind==="amount" ? "COD_LIMIT_AMOUNT:"+denial.limit : "COD_LIMIT_"+denial.kind.toUpperCase());
      if(error.message==="Verify your phone number before using COD")throw new Error("Please verify your phone number with the SMS code first.");
      throw new Error("Could not place your order. Check My Orders before trying again.");
    }

    const { error: ie } = await supabaseAdmin
      .from("order_items")
      .insert(data.items.map((i) => ({ ...i, order_id: order.id })));
    if (ie) {
      await supabaseAdmin.from("orders").delete().eq("id", order.id);
      throw new Error(ie.message);
    }

    try {
      await saveFoodOrderDetails(supabaseAdmin, order.id, foodOrderDetails, shipping);
    } catch (foodError: any) {
      await supabaseAdmin.from("orders").delete().eq("id", order.id);
      throw new Error(foodError?.message ?? "Could not save food order details");
    }

    let storeCreditApplied = 0;
    let amountDue = Number(order.total);
    if (data.use_store_credit) {
      const { data: creditRows, error: creditError } = await (context.supabase as any)
        .rpc("apply_store_credit_to_order", { _order_id: order.id, _requested_amount: data.store_credit_amount ?? null });
      if (creditError) {
        await supabaseAdmin.from("orders").delete().eq("id", order.id);
        throw new Error(creditError.message || "Could not apply Kivora Store Credit");
      }
      const credit = Array.isArray(creditRows) ? creditRows[0] : creditRows;
      storeCreditApplied = Number(credit?.applied ?? 0);
      amountDue = Number(credit?.amount_due ?? order.total);
    }
    if (amountDue <= 0) {
      const { finalizePaidOrder } = await import("./paid-order.server");
      const outcome = await finalizePaidOrder(order.id, null, 0);
      if (outcome !== "finalized" && outcome !== "already_paid") throw new Error("Order requires support review. Do not pay again.");
      return { order_id: order.id, order_number: order.order_number ?? order.id.slice(0, 8), store_credit_applied: storeCreditApplied, amount_due: 0, paid_with_store_credit: true };
    }

    const orderRef = order.order_number ?? order.id.slice(0, 8);


    // Record the coupon use (best-effort)
    if (data.coupon_code && discount > 0) {
      const { redeemCoupon } = await import("./coupons.functions");
      await redeemCoupon(data.coupon_code);
    }

    // Buyer inbox confirmation
    await supabaseAdmin.from("inbox_messages").insert({
      user_id: order.user_id,
      title: `Order #${orderRef} placed`,
      body: `Thank you! Your Pay on Delivery order of ${order.item_count} item(s) totalling GH₵ ${Number(order.total).toFixed(2)} has been received. Amount due to the courier: GH₵ ${amountDue.toFixed(2)}.`,
    });

    // SMS notifications (best-effort, never block)
    const { trySendSMS, normalizeGhanaPhone } = await import("./sms.server");
    const itemLines = data.items
      .map((i) => `${i.qty} x ${String(i.name).slice(0, 40)}`)
      .join(", ");
    const dest =
      order.delivery_type === "pickup"
        ? `Pickup: ${order.pickup_station ?? "station"}`
        : `Delivery: ${[smsSafe(order.delivery_address, 120), smsSafe(order.delivery_city, 40), smsSafe(order.delivery_region, 40)].filter(Boolean).join(", ")}`;
    const { data: __shopItems } = await supabaseAdmin.from("order_items").select("seller_id").eq("order_id", order.id);
      const __sids = [...new Set((__shopItems ?? []).map((i: any) => i.seller_id).filter(Boolean))] as string[];
      const { data: __shops } = __sids.length ? await supabaseAdmin.from("seller_profiles").select("user_id, shop_name").in("user_id", __sids) : { data: [] as any[] };
      const shopMap = new Map((__shops ?? []).map((x: any) => [x.user_id, x.shop_name as string]));
      const shopNames = [...shopMap.values()].filter(Boolean).join(", ");
    if (order.delivery_phone) {
      await trySendSMS(
        order.delivery_phone,
        `KIVORA GH\nOrder #${orderRef} PLACED (Pay on Delivery)${shopNames ? ` from ${shopNames}` : ""}.\nItems: ${itemLines}\nAmount due on delivery: GH${"\u20B5"} ${amountDue.toFixed(2)}\n${dest}\nPlease have the exact amount (cash or MoMo) ready for the courier. Track it in the Kivora app.`
      );
    }


    // Alert each seller in the order
    const { data: soldItems } = await supabaseAdmin
      .from("order_items")
      .select("seller_id")
      .eq("order_id", order.id);
    const sellerIds = [
      ...new Set((soldItems ?? []).map((i) => i.seller_id).filter(Boolean)),
    ] as string[];
    if (sellerIds.length > 0) {
      const { data: sellerProfiles } = await supabaseAdmin
        .from("seller_profiles")
        .select("user_id, phone, shop_name")
        .in("user_id", sellerIds);
      for (const sp of sellerProfiles ?? []) {
        if (sp.phone && normalizeGhanaPhone(sp.phone)) {
          await trySendSMS(
            sp.phone,
            `KIVORA GH - ${sp.shop_name}\nNew PAY ON DELIVERY order #${orderRef}.\nItems: ${itemLines}\nCollect GH${"\u20B5"} ${amountDue.toFixed(2)} on delivery.\nBuyer: ${smsSafe(order.delivery_name, 60)} (${order.delivery_phone ?? "n/a"})\n${dest}\nLog in to your Seller Hub to process it.`
          );

        }
        if (sp.user_id) {
          await supabaseAdmin.from("inbox_messages").insert({
            user_id: sp.user_id,
            title: `${sp.shop_name}: new order #${orderRef}`,
            body: `You have a new Pay on Delivery order. Head to your Seller Hub → Orders to process it.`,
          });
        }
      }
    }

    const { flushPushNotifications } = await import("./push.server");
    await flushPushNotifications();
    return { order_id: order.id, order_number: orderRef, store_credit_applied: storeCreditApplied, amount_due: amountDue, paid_with_store_credit: false };
  });
