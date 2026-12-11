import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type SellerOrderItem = {
  id: string;
  name: string;
  qty: number;
  price: number;
  image_url: string | null;
  fulfillment_status: string;
};

export type SellerOrder = {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  created_at: string;
  estimated_delivery_date: string | null;
  delivery_name: string | null;
  delivery_phone: string | null;
  delivery_address: string | null;
  delivery_city: string | null;
  delivery_region: string | null;
  delivery_type: string;
  pickup_station: string | null;
  delivery_notes: string | null;
  destination_latitude:number|null;
  destination_longitude:number|null;
  customer_email: string | null;
  customer_name: string | null;
  items: SellerOrderItem[];
  subtotal: number;
  payment_method: string;
  order_total: number;
  sole_seller: boolean;
  pickup_verification_unavailable?: boolean;
  partner_pickup?: { station_name:string; station_code:string; station_address:string; station_town:string; station_region:string; parcel_id:string|null; barcode:string|null; status:string|null; parcel_size:string; enabled:boolean } | null;
  food_order: { fulfillment_method: string; requested_for: string | null; preparation_minutes: number; status: string; delivery_fee: number } | null;
  shop: {
    shop_name: string;
    phone: string | null;
    store_region: string | null;
    location: string | null;
    slug: string | null;
  } | null;
};

async function buildSellerOrders(
  userId: string,
  supabase: any,
  orderFilter?: string
): Promise<SellerOrder[]> {
  const { data: roleRow } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "seller")
    .maybeSingle();
  if (!roleRow) return [];

  let itemsQ = supabase.from("order_items").select("*").eq("seller_id", userId);
  if (orderFilter) itemsQ = itemsQ.eq("order_id", orderFilter);
  const { data: items } = await itemsQ;
  if (!items || items.length === 0) return [];

  const orderIds = [...new Set(items.map((i: any) => i.order_id))] as string[];
  const { data: orders } = await supabase
    .from("orders")
    .select("*")
    .in("id", orderIds)
    .order("created_at", { ascending: false });
  if (!orders) return [];

  const userIds = [...new Set(orders.map((o: any) => o.user_id))] as string[];
  const { data: profiles } = await supabaseAdmin
    .from("profiles")
    .select("id, email, display_name")
    .in("id", userIds);
  const pmap = new Map((profiles ?? []).map((p: any) => [p.id, p]));
  const [{ data: allItems }, { data: foodDetails }, { data: shop }] = await Promise.all([
    supabaseAdmin.from("order_items").select("order_id, seller_id").in("order_id", orderIds),
    supabaseAdmin.from("food_order_details").select("order_id, fulfillment_method, requested_for, preparation_minutes, status, delivery_fee").in("order_id", orderIds),
    supabaseAdmin
      .from("seller_profiles")
      .select("shop_name, phone, store_region, location, slug")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  return orders.map((o: any) => {
    const myItems = items.filter((i: any) => i.order_id === o.id);
    const profile = pmap.get(o.user_id);
    return {
      id: o.id,
      order_number: o.order_number,
      status: o.status,
      payment_status: o.payment_status,
      created_at: o.created_at,
      estimated_delivery_date: o.estimated_delivery_date??null,
      delivery_name: o.delivery_name,
      delivery_phone: o.delivery_phone,
      delivery_address: o.delivery_address,
      destination_latitude:orderFilter?o.destination_latitude??null:null,
      destination_longitude:orderFilter?o.destination_longitude??null:null,
      delivery_city: o.delivery_city,
      delivery_region: o.delivery_region,
      delivery_type: o.delivery_type,
      pickup_station: o.pickup_station,
      delivery_notes: o.delivery_notes,
      customer_email: profile?.email ?? null,
      customer_name: profile?.display_name ?? o.delivery_name,
      items: myItems.map((i: any) => ({
        id: i.id,
        name: i.name,
        qty: i.qty,
        price: Number(i.price),
        image_url: i.image_url,
        fulfillment_status: i.fulfillment_status,
      })),
      subtotal: myItems.reduce((s: number, i: any) => s + Number(i.price) * i.qty, 0),
      payment_method: o.payment_method,
      order_total: Number(o.total),
      sole_seller: (allItems ?? [])
        .filter((x: any) => x.order_id === o.id)
        .every((x: any) => x.seller_id === userId),
      food_order: (() => { const f: any = (foodDetails ?? []).find((x: any) => x.order_id === o.id); return f ? { fulfillment_method: f.fulfillment_method, requested_for: f.requested_for, preparation_minutes: Number(f.preparation_minutes), status: f.status, delivery_fee: Number(f.delivery_fee) } : null; })(),
      shop: shop
        ? {
            shop_name: shop.shop_name,
            phone: shop.phone,
            store_region: shop.store_region,
            location: shop.location,
            slug: shop.slug,
          }
        : null,
    };
  });
}

export const getSellerOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    return buildSellerOrders(context.userId, context.supabase);
  });

export const getSellerOrder = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }) => {
    const list = await buildSellerOrders(context.userId, context.supabase, data.orderId);
    const order=list[0];
    if(!order)return null;
    // Door orders are independent of the pickup subsystem. Partner assignments
    // are created with delivery_type=pickup. Unknown delivery types fail closed.
    if(order.delivery_type==="door")return {...order,partner_pickup:null,pickup_verification_unavailable:false} as SellerOrder;
    const {data:pickup,error}=await (context.supabase as any).rpc("pickup_seller_order_context",{_order_id:data.orderId});
    if(error||typeof pickup?.partner!=="boolean"){
      return {...order,partner_pickup:null,pickup_verification_unavailable:true} as SellerOrder;
    }
    return {...order,partner_pickup:pickup.partner?pickup.details:null,pickup_verification_unavailable:false} as SellerOrder;
  });


/**
 * Food order progress is intentionally separate from the marketplace order/payment
 * status. The seller can only advance an order belonging to their own food shop.
 */
export const updateFoodOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({ orderId: z.string().uuid(), status: z.enum([
      "accepted", "preparing", "ready_for_pickup", "out_for_delivery", "completed"
    ]) }).parse(input)
  )
  .handler(async ({ context, data }) => {
    const { userId } = context;
    const { data: isSeller } = await supabaseAdmin.from("user_roles").select("id").eq("user_id", userId).eq("role", "seller").maybeSingle();
    if (!isSeller) throw new Error("Only active sellers can update food orders.");

    const { data: foodOrder, error: foodError } = await supabaseAdmin
      .from("food_order_details")
      .select("order_id,seller_id,fulfillment_method,status")
      .eq("order_id", data.orderId)
      .eq("seller_id", userId)
      .maybeSingle();
    if (foodError) throw new Error(foodError.message);
    if (!foodOrder) throw new Error("Food order not found for this seller.");

    const { data: order, error: orderError } = await supabaseAdmin
      .from("orders")
      .select("status,payment_status,payment_method")
      .eq("id", data.orderId)
      .maybeSingle();
    if (orderError) throw new Error(orderError.message);
    if (!order || order.status === "cancelled") throw new Error("This order is cancelled and cannot be updated.");

    const foodCollection=order.payment_method==="pay_on_collection"&&foodOrder.fulfillment_method==="pickup";
    if(foodCollection&&data.status==="completed")throw Error("Complete food pickup using the customer collection code.");
    if (order.payment_method !== "cod" && order.payment_status !== "paid" && !foodCollection) {
      throw new Error("This online order has not been confirmed as paid yet.");
    }

    const current = String(foodOrder.status);
    const nextByCurrent: Record<string, string> = {
      placed: "accepted",
      accepted: "preparing",
      preparing: foodOrder.fulfillment_method === "pickup" ? "ready_for_pickup" : "out_for_delivery",
      ready_for_pickup: "completed",
      out_for_delivery: "completed",
    };
    if (nextByCurrent[current] !== data.status) {
      throw new Error("This food order cannot move from " + current.replaceAll("_", " ") +
        " to " + data.status.replaceAll("_", " ") + ". Refresh the page and try the next available step.");
    }

    const timestampColumn: Record<string, string> = {
      accepted: "accepted_at",
      preparing: "preparing_at",
      ready_for_pickup: "ready_at",
      out_for_delivery: "dispatched_at",
      completed: "completed_at",
    };
    const update = {
      status: data.status,
      [timestampColumn[data.status]]: new Date().toISOString(),
    } as never;
    const { data: changed, error: updateError } = await supabaseAdmin
      .from("food_order_details")
      .update(update)
      .eq("order_id", data.orderId)
      .eq("seller_id", userId)
      .eq("status", current)
      .select("status")
      .maybeSingle();

    if (updateError) throw new Error(updateError.message);
    if (!changed) throw new Error("The order was updated elsewhere. Refresh to see its latest status.");

    // Notify the buyer in Kivora's notification bell and inbox for every food-status change.
    const { data: buyerOrder, error: buyerOrderError } = await supabaseAdmin
      .from("orders")
      .select("user_id, order_number, delivery_phone")
      .eq("id", data.orderId)
      .single();
    if (buyerOrderError) throw new Error(buyerOrderError.message);

    const { data: shop } = await supabaseAdmin
      .from("seller_profiles")
      .select("shop_name")
      .eq("user_id", userId)
      .maybeSingle();
    const shopName = shop?.shop_name || "the food seller";
    const statusLabels: Record<string, string> = {
      accepted: "accepted your order",
      preparing: "started preparing your order",
      ready_for_pickup: "your order is ready for pickup",
      out_for_delivery: "your order is out for delivery",
      completed: "your order has been completed",
    };
    const statusMessage = statusLabels[changed.status] || "updated your order";
    const title = `Food order #${buyerOrder.order_number}: ${changed.status.replaceAll("_", " ")}`;
    const body = `${shopName} ${statusMessage}. Open Kivora to view the latest progress.`;
    const link = `/orders/${data.orderId}`;

    const { error: notificationError } = await supabaseAdmin.from("notifications").insert({
      user_id: buyerOrder.user_id,
      type: "food_order_status",
      title,
      body,
      link,
    });
    if (notificationError) console.warn("Food order notification insert failed:", notificationError);

    const { error: inboxError } = await supabaseAdmin.from("inbox_messages").insert({
      user_id: buyerOrder.user_id,
      title,
      body,
    });
    if (inboxError) console.warn("Food order inbox message insert failed:", inboxError);

    try {
      const { flushPushNotifications } = await import("./push.server");
      await flushPushNotifications([buyerOrder.user_id]);
    } catch (pushError) {
      console.warn("Food order push notification failed:", pushError);
    }

    if(changed.status==="ready_for_pickup"&&buyerOrder.delivery_phone){
      try{
        const {trySendSMS,normalizeGhanaPhone}=await import("./sms.server");
        const phone=normalizeGhanaPhone(buyerOrder.delivery_phone);
        if(phone)await trySendSMS(phone,`KIVORA GH: Food order #${buyerOrder.order_number} is ready for pickup at ${shopName}. Visit the vendor's shop. Open My Orders for collection details.`);
      }catch(error){console.warn("Food ready SMS failed",data.orderId);}
    }

    return { ok: true, status: changed.status };
  });

export const updateItemFulfillment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        itemIds: z.array(z.string().uuid()).min(1).max(100),
        status: z.enum(["processing", "shipped", "delivered"]),
        rider_name: z.string().trim().max(60).regex(/^[\p{L}\p{M} .'-]*$/u, "Rider name can only contain letters").optional(),
        rider_phone: z.string().trim().max(20).regex(/^\+?[0-9 ]*$/, "Enter a valid rider phone").optional(),
        tracking_note: z.string().trim().max(300).optional(),
      })
      .parse(input)
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;

    // Fulfillment can only move forward. Sellers cannot undo shipped/delivered.
    // Rank: processing (0) → shipped (1) → delivered (2). Admin must reverse if needed.
    const rank: Record<string, number> = {
      pending: 0,
      processing: 0,
      shipped: 1,
      delivered: 2,
      cancelled: -1,
    };
    const targetRank = rank[data.status];
    if (targetRank === undefined || targetRank < 0) {
      throw new Error("Invalid fulfillment status");
    }

    const { data: existing, error: loadErr } = await supabase
      .from("order_items")
      .select("id, order_id, fulfillment_status")
      .in("id", data.itemIds)
      .eq("seller_id", userId);
    if (loadErr) throw new Error(loadErr.message);
    if (!existing?.length) throw new Error("No matching order items found");

    // Ordinary delivery updates must not depend on pickup table privileges.
    const ids=[...new Set(existing.map(row=>row.order_id))];
    const {data:deliveryOrders,error:deliveryError}=await supabase.from("orders").select("id,delivery_type").in("id",ids);
    if(deliveryError||!deliveryOrders||deliveryOrders.length!==ids.length)throw new Error("Unable to verify delivery type.");
    for(const order of deliveryOrders){
      if(order.delivery_type==="door")continue;
      const {data:pickup,error}=await (supabase as any).rpc("pickup_seller_order_context",{_order_id:order.id});
      if(error||typeof pickup?.partner!=="boolean")throw new Error("Unable to verify pickup assignment.");
      if(pickup.partner)throw new Error("Use the pickup parcel workflow for this order.");
    }
    for (const row of existing) {
      const current = String(row.fulfillment_status ?? "processing").toLowerCase();
      const currentRank = rank[current] ?? 0;
      if (current === "cancelled") {
        throw new Error("Cancelled items cannot be updated");
      }
      if (targetRank <= currentRank) {
        throw new Error(
          `Cannot change status from "${current}" to "${data.status}". ` +
            "Shipped and delivered updates cannot be undone. Contact admin if a correction is needed."
        );
      }
    }

    const { data: updated, error } = await supabase
      .from("order_items")
      .update({
        fulfillment_status: data.status,
        ...(data.status === "shipped"
          ? {
              rider_name: data.rider_name || null,
              rider_phone: data.rider_phone || null,
              tracking_note: data.tracking_note || null,
            }
          : {}),
      })
      .in("id", data.itemIds)
      .eq("seller_id", userId)
      .select("order_id");
    if (error) throw new Error(error.message);
    if (!updated?.length) throw new Error("Update failed — no items were changed");

    // Notify buyers by SMS when items ship or are delivered (best-effort)
    if (data.status === "shipped" || data.status === "delivered") {
      const orderIds = [...new Set((updated ?? []).map((r: any) => r.order_id))].filter(Boolean);
      if (orderIds.length > 0) {
        const { data: orders } = await supabaseAdmin
          .from("orders")
          .select("order_number, delivery_phone")
          .in("id", orderIds as string[]);
        const { trySendSMS } = await import("./sms.server");
        const { data: shop } = await supabaseAdmin
          .from("seller_profiles")
          .select("shop_name")
          .eq("user_id", userId)
          .maybeSingle();
        const from = shop?.shop_name ? ` from ${shop.shop_name}` : "";
        const rider = data.rider_name
          ? ` Rider: ${data.rider_name}${data.rider_phone ? " (" + data.rider_phone + ")" : ""}.`
          : "";
        const verb =
          data.status === "shipped"
            ? `is on its way.${rider}`
            : "has been delivered. Please confirm receipt in the app.";
        for (const o of orders ?? []) {
          if (o.delivery_phone) {
            await trySendSMS(
              o.delivery_phone,
              `Kivora: Your order #${o.order_number}${from} ${verb} Thank you for shopping with us!`
            );
          }
        }
      }
    }
    const { flushPushNotifications } = await import("./push.server");
    await flushPushNotifications();
    return { ok: true };
  });
