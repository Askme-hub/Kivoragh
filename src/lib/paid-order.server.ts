// Server-only: atomically records a verified payment before notifying the parties.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type PaymentOutcome = "finalized" | "already_paid" | "review" | "blocked";

export async function finalizePaidOrder(orderId: string, reference: string | null, externalAmount: number): Promise<PaymentOutcome> {
  const { data: outcome, error } = await supabaseAdmin.rpc("finalize_verified_order_payment", {
    _order_id: orderId, _reference: reference as string, _external_amount: externalAmount,
  });
  if (error) throw new Error("Payment reconciliation failed: " + error.message);
  if (outcome === "already_paid" || outcome === "review" || outcome === "blocked") return outcome;
  if (outcome !== "finalized") throw new Error("Unexpected payment reconciliation result");
  // Payment is already committed; notification failures must not imply payment failure.
  try {
  const { data: order, error: orderError } = await supabaseAdmin.from("orders").select("*").eq("id", orderId).single();
  if (orderError || !order) throw new Error("Could not load confirmed order");
  if (order.status === "cancelled") return "review";

  try {
    if (order.coupon_code) {
      const { redeemCoupon } = await import("./coupons.functions");
      await redeemCoupon(order.coupon_code);
    }
  } catch (e) { console.warn("coupon redeem failed", e); }

  const orderRef = order.order_number ?? order.id.slice(0, 8);
  const { data: existingMsg } = await supabaseAdmin
    .from("inbox_messages").select("id")
    .eq("user_id", order.user_id).eq("title", `Order #${orderRef} placed`).maybeSingle();
  if (!existingMsg) {
    await supabaseAdmin.from("inbox_messages").insert({
      user_id: order.user_id,
      title: `Order #${orderRef} placed`,
      body: `Thank you! Your order of ${order.item_count} item(s) totalling GH₵ ${Number(order.total).toFixed(2)} has been received and is being processed. We'll keep you updated on delivery.`,
    });
  }

  const { trySendSMS, normalizeGhanaPhone } = await import("./sms.server");
  const { data: items } = await supabaseAdmin
    .from("order_items").select("name, qty, seller_id").eq("order_id", order.id);
  const itemLines = (items ?? []).map((i: any) => `${i.qty} x ${String(i.name).slice(0, 40)}`).join(", ");
  const dest = order.delivery_type === "pickup"
    ? `Pickup: ${order.pickup_station ?? "station"}`
    : `Delivery: ${[order.delivery_address, order.delivery_city, order.delivery_region].filter(Boolean).join(", ")}`;
  const sellerIds = [...new Set((items ?? []).map((i: any) => i.seller_id).filter(Boolean))] as string[];
  const { data: sellers } = sellerIds.length
    ? await supabaseAdmin.from("seller_profiles").select("user_id, phone, shop_name").in("user_id", sellerIds)
    : { data: [] as any[] };
  const shopNames = (sellers ?? []).map((s: any) => s.shop_name).filter(Boolean).join(", ");
  const C = "GH\u20B5";

  if (order.delivery_phone) {
    await trySendSMS(
      order.delivery_phone,
      `KIVORA GH\nOrder #${orderRef} CONFIRMED (Paid Online)${shopNames ? ` from ${shopNames}` : ""}.\nItems: ${itemLines || `${order.item_count} item(s)`}\nSubtotal: ${C} ${(Number(order.total) - Number(order.shipping_fee ?? 0)).toFixed(2)}\nShipping: ${C} ${Number(order.shipping_fee ?? 0).toFixed(2)}\nTotal paid: ${C} ${Number(order.total).toFixed(2)}\n${dest}\nTrack your order in the Kivora app. Support: 0257573471`
    );
  }

  for (const sp of sellers ?? []) {
    if (sp.phone && normalizeGhanaPhone(sp.phone)) {
      await trySendSMS(
        sp.phone,
        `KIVORA GH - ${sp.shop_name}\nNew PAID order #${orderRef}.\nItems: ${itemLines || `${order.item_count} item(s)`}\nBuyer: ${order.delivery_name ?? ""} (${order.delivery_phone ?? "n/a"})\n${dest}\nLog in to your Seller Hub to process and ship it.`
      );
    }
    if (sp.user_id) {
      await supabaseAdmin.from("inbox_messages").insert({
        user_id: sp.user_id,
        title: `${sp.shop_name}: new order #${orderRef}`,
        body: `You have a new paid order. Head to your Seller Hub → Orders to process it.`,
      });
    }
  }

  try {
    const { flushPushNotifications } = await import("./push.server");
    await flushPushNotifications();
  } catch (e) { console.warn("push flush failed", e); }
  } catch (e) { console.warn("Paid order notification failed", e); }
  return "finalized";
}
