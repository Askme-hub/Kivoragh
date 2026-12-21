import { createFileRoute } from "@tanstack/react-router";

// Moolre payment callback. Signature is verified, then the result is re-checked
// with Moolre's status API before an order is marked paid.
export const Route = createFileRoute("/api/public/moolre-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env.MOOLRE_WALLET_SECRET;
        if (!secret) return new Response("Not configured", { status: 500 });
        const raw = await request.text();
        const { verifyMoolreSignature, moolreStatus } = await import("@/lib/moolre.server");
        if (!verifyMoolreSignature(raw, request.headers.get("x-moolre-signature"), secret)) {
          return new Response("Invalid signature", { status: 400 });
        }
        let event: any;
        try { event = JSON.parse(raw); } catch { return new Response("Bad body", { status: 400 }); }
        const ref = typeof event?.data?.externalref === "string" ? event.data.externalref.slice(0, 200) : null;
        if (!ref) return new Response("ok");
        // Internal allocations are not external transactions. Master payments
        // must not fall through to the legacy order or subscription handlers.
        if (ref.startsWith("KVG-ALLOC-")) return new Response("Invalid external reference", { status: 409 });
        if (ref.startsWith("KVG-")) {
          const { reconcileMasterPayment } = await import("@/lib/grouped-payment.server");
          const outcome = await reconcileMasterPayment(ref);
          return new Response(outcome, { status: outcome === "finalized" ? 200 : 503 });
        }

        // Restaurant references never fall through to ordinary orders or subscriptions.
        if (ref.startsWith("KVD-") || ref.startsWith("KVP-")) {
          const { reconcileDiningPayment } = await import("@/lib/dining-payment.server");
          const outcome = await reconcileDiningPayment(ref);
          return new Response(outcome, { status: ["paid","already_paid","failed","already_failed","review"].includes(outcome) ? 200 : 503 });
        }

        // Seller-plan callbacks use the original immutable price.
        if (ref.startsWith("SUB-")) {
          const { loadSubscriptionIntent, activateSubscription, recordSubscriptionFailure } = await import("@/lib/subscription-activate.server");
          const intent = await loadSubscriptionIntent(ref, "moolre");
          if (!intent) {
            console.warn("Subscription intent missing; manual reconciliation required", { reference: ref });
            return new Response("Subscription requires review", { status: 409 });
          }
          if (intent.status === "paid") return new Response("ok");
          const s = await moolreStatus(ref);
          if (s.txstatus !== 0 && s.externalref !== ref) return new Response("Subscription reference mismatch", { status: 409 });
          if (s.txstatus === 1) {
            const { isMatchingMoolrePayment } = await import("@/lib/moolre-verification");
            if (!isMatchingMoolrePayment(s, { reference: ref, amountGhs: Number(intent.amount) })) return new Response("Subscription amount mismatch", { status: 409 });
            await activateSubscription(ref, "moolre", Math.round(Number(s.amount) * 100) / 100);
          } else if (s.txstatus === 2) {
            await recordSubscriptionFailure(ref, "moolre");
          }
          return new Response("ok");
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: order } = await supabaseAdmin.from("orders")
          .select("id, total, store_credit_applied, payment_status").eq("payment_reference", ref).maybeSingle();
        if (!order || order.payment_status === "paid") return new Response("ok");

        const s = await moolreStatus(ref);
        // The status endpoint is authoritative. Match both the original
        // external reference and the amount before accepting a successful debit.
        if (s.externalref !== ref) {
          console.error("Moolre status reference mismatch", { orderId: order.id, expectedRef: ref, returnedRef: s.externalref });
          return new Response("Payment reference mismatch", { status: 409 });
        }
        if (s.txstatus === 1) {
          const { isMatchingMoolrePayment } = await import("@/lib/moolre-verification");
          // Store credit is applied before the MoMo prompt, so only the remainder is charged.
          const expectedAmount = Number(order.total) - Number(order.store_credit_applied ?? 0);
          if (!isMatchingMoolrePayment(s, { reference: ref, amountGhs: expectedAmount })) {
            console.error("Moolre payment details mismatch", {
              orderId: order.id,
              expectedAmount,
              paidAmount: s.amount,
              returnedRef: s.externalref,
            });
            return new Response("Payment details mismatch", { status: 409 });
          }
          const { finalizePaidOrder } = await import("@/lib/paid-order.server");
          const outcome = await finalizePaidOrder(order.id, ref, Math.round(expectedAmount * 100) / 100);
          if (outcome === "blocked") return new Response("Payment requires review", { status: 409 });
        } else if (s.txstatus === 2) {
          const { error: updateError } = await supabaseAdmin.from("orders")
            .update({ payment_status: "failed" })
            .eq("id", order.id)
            .eq("payment_status", "pending");
          if (updateError) throw new Error(`Could not record Moolre payment failure: ${updateError.message}`);
        }
        return new Response("ok");
      },
    },
  },
});
