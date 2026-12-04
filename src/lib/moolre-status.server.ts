// Server-only verification shared by the website and Android recovery endpoint.
import { isMatchingMoolrePayment } from "./moolre-verification";
export async function ownMoolreOrder(orderId: string, userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: order } = await supabaseAdmin.from("orders")
    .select("id, total, store_credit_applied, payment_status, payment_reference, status, payment_method").eq("id", orderId).eq("user_id", userId).maybeSingle();
  if (!order || !order.payment_reference) throw new Error("Order not found");
  return order;
}


export async function checkOwnedMoolrePayment(orderId:string,userId:string) {
    const order = await ownMoolreOrder(orderId, userId);
    if (order.payment_status === "paid") return order.status === "cancelled" ? { status: "review" as const, reason: "Payment received for a cancelled order. Contact Kivora support for refund review. Do not pay again." } : { status: "paid" as const };
    const { moolreStatus } = await import("./moolre.server");
    const s = await moolreStatus(order.payment_reference!);

    // A successful provider status is not enough: bind it to this order's
    // stored reference and the exact amount charged after store credit.
    if (s.txstatus !== 0 && s.externalref !== order.payment_reference) {
      console.error("Moolre polling reference mismatch", {
        orderId: order.id,
        expectedRef: order.payment_reference,
        returnedRef: s.externalref,
      });
      throw new Error("We couldn't verify this payment yet. Please contact support before retrying.");
    }

    if (s.txstatus === 1) {
      const amountDue = Number(order.total) - Number(order.store_credit_applied ?? 0);
      if (!isMatchingMoolrePayment(s, { reference: order.payment_reference!, amountGhs: amountDue })) {
        console.error("Moolre polling payment mismatch", {
          orderId: order.id,
          expectedAmount: amountDue,
          paidAmount: s.amount,
          returnedRef: s.externalref,
        });
        throw new Error("We couldn't verify this payment yet. Please contact support before retrying.");
      }
      const { finalizePaidOrder } = await import("./paid-order.server");
      const outcome = await finalizePaidOrder(order.id, order.payment_reference!, Math.round(amountDue * 100) / 100);
      if (outcome === "review" || outcome === "blocked") return { status: "review" as const, reason: "Payment requires Kivora support review. Do not pay again." };
      return { status: "paid" as const };
    }
    if (s.txstatus === 2) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: changed, error } = await supabaseAdmin.from("orders")
        .update({ payment_status: "failed" })
        .eq("id", order.id)
        .eq("payment_status", "pending")
        .select("id").maybeSingle();
      if (error) throw new Error("Could not record the failed payment status: " + error.message);
      if (!changed) {
        const latest = await ownMoolreOrder(orderId, userId);
        if (latest.payment_status === "paid") return latest.status === "cancelled" ? { status: "review" as const, reason: "Payment received. Contact support for refund review." } : { status: "paid" as const };
      }
      return { status: "failed" as const, reason: s.reason ?? "Payment was declined or cancelled." };
    }
    if (order.status === "cancelled" || order.payment_status === "failed") return { status: "review" as const, reason: "Order closed; payment is not definitively resolved. Check your payment history and contact support before retrying." };
    return { status: "pending" as const };
}
