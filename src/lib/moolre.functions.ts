import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const Channel = z.enum(["MTN", "TELECEL", "AT"]);
const Payer = z.string().trim().min(9).max(16).regex(/^[0-9+\s]+$/);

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

/** Create the order and push a Mobile Money approval prompt to the buyer's phone. */
export const startMoolrePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    items: z.array(ItemSchema).min(1).max(100),
    delivery: DeliverySchema,
    coupon_code: z.string().trim().max(50).optional(),
    expected_order_total: z.number().finite().min(0).max(1000000000).optional(),
    use_store_credit: z.boolean().optional().default(false),
    store_credit_amount: z.number().min(0).max(1000000000).optional(),
    food_order: z.object({ scheduled_for: z.string().datetime().nullable().optional() }).optional(),
    channel: Channel,
    payer: Payer,
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { moolreCollect } = await import("./moolre.server");
    const { createPendingOnlineOrder } = await import("./online-order.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { order, total } = await createPendingOnlineOrder(context.userId, data as any);
    let amountDue = Number(total);
    let storeCreditApplied = 0;
    if (data.use_store_credit) {
      const { data: creditRows, error: creditError } = await (context.supabase as any)
        .rpc("apply_store_credit_to_order", { _order_id: order.id, _requested_amount: data.store_credit_amount ?? null });
      if (creditError) {
        await supabaseAdmin.from("orders").delete().eq("id", order.id);
        throw new Error(creditError.message || "Could not apply Kivora Store Credit");
      }
      const credit = Array.isArray(creditRows) ? creditRows[0] : creditRows;
      storeCreditApplied = Number(credit?.applied ?? 0);
      amountDue = Number(credit?.amount_due ?? total);
    }
    if (amountDue <= 0) {
      const { finalizePaidOrder } = await import("./paid-order.server");
      const outcome = await finalizePaidOrder(order.id, null, 0);
      if (outcome !== "finalized" && outcome !== "already_paid") throw new Error("Order requires support review. Do not pay again.");
      return { order_id: order.id, next: "paid" as const, message: "Your order is fully paid with Kivora Store Credit.", store_credit_applied: storeCreditApplied, amount_due: 0 };
    }
    const reference = `KV-${order.id.replace(/-/g, "").slice(0, 12)}-${Date.now()}`;
    const { data: prepared, error: referenceError } = await supabaseAdmin.from("orders")
      .update({ payment_reference: reference, payment_method: "online" } as any)
      .eq("id", order.id)
      .eq("payment_status", "pending")
      .eq("status", "pending_payment")
      .eq("store_credit_applied", storeCreditApplied)
      .is("payment_reference", null)
      .select("id").maybeSingle();
    if (referenceError || !prepared) {
      // Preserve order and credit ledger for cancellation/reconciliation.
      throw new Error("Could not securely prepare this payment. Please try again.");
    }
    let r: { next: "otp" | "prompt" | "error"; message?: string };
    try {
      r = await moolreCollect({ channel: data.channel, payer: data.payer, amount: amountDue, externalref: reference });
    } catch {
      // A network timeout is ambiguous: the provider may have received the request.
      // Keep the order pending and let the status checker confirm it before retrying.
      return { order_id: order.id, next: "prompt" as const, message: "We're checking your payment request. Please wait for confirmation before trying again.", store_credit_applied: storeCreditApplied, amount_due: amountDue };
    }
    if (r.next === "error") {
      const { error: failError } = await supabaseAdmin.from("orders")
        .update({ payment_status: "failed" })
        .eq("id", order.id)
        .eq("payment_status", "pending");
      if (failError) throw new Error("The payment provider rejected the request, but the order status could not be updated. Please contact support.");
      return { order_id: order.id, next: "error" as const, message: r.message ?? "The payment request could not be started." };
    }
    return { order_id: order.id, next: r.next, message: r.message, store_credit_applied: storeCreditApplied, amount_due: amountDue };
  });

/** Submit the one-time SMS code (first payment from a phone number). */
export const submitMoolreOtp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    order_id: z.string().uuid(), channel: Channel, payer: Payer,
    otp: z.string().trim().min(4).max(10).regex(/^\d+$/),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { moolreCollect } = await import("./moolre.server");
    const {ownMoolreOrder}=await import("./moolre-status.server");
    const order = await ownMoolreOrder(data.order_id, context.userId);
    if (order.status === "cancelled" || order.payment_status === "failed" || order.payment_method !== "online") throw new Error("This payment request is closed. Check order status or contact support before paying again.");
    if (order.payment_status === "paid") return { next: "paid" as const };
    if (order.payment_status !== "pending") throw new Error("Payment request is no longer pending.");
    const r = await moolreCollect({ channel: data.channel, payer: data.payer, amount: Number(order.total) - Number(order.store_credit_applied ?? 0), externalref: order.payment_reference!, otpcode: data.otp });
    if (r.next === "error") throw new Error(r.message);
    if (r.next === "otp") throw new Error("That code didn't work. Check the SMS and try again.");
    return { next: r.next };
  });

/** Poll the payment result; marks the order paid exactly once. */
export const checkMoolrePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ order_id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const {checkOwnedMoolrePayment}=await import("./moolre-status.server");
    return checkOwnedMoolrePayment(data.order_id,context.userId);
  });
