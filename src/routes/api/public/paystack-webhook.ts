import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const Route = createFileRoute("/api/public/paystack-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env.PAYSTACK_SECRET_KEY;
        if (!secret) return new Response("Not configured", { status: 500 });

        const body = await request.text();
        const signature = request.headers.get("x-paystack-signature") ?? "";
        const expected = createHmac("sha512", secret).update(body).digest("hex");

        try {
          if (
            signature.length !== expected.length ||
            !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
          ) {
            return new Response("Invalid signature", { status: 401 });
          }
        } catch {
          return new Response("Invalid signature", { status: 401 });
        }

        let event: any;
        try { event = JSON.parse(body); } catch { return new Response("Invalid body", { status: 400 }); }
        if (event.event === "charge.success") {
          const reference = event.data?.reference as string | undefined;
          const amount = event.data?.amount as number | undefined;
          if (reference) {
            const { data: order } = await supabaseAdmin
              .from("orders")
              .select("id, total, store_credit_applied, payment_status, user_id, item_count, order_number")
              .eq("payment_reference", reference)
              .maybeSingle();
            if (order && order.payment_status !== "paid") {
              const amountMatches = event.data?.currency === "GHS" && amount != null && Math.round((Number(order.total) - Number(order.store_credit_applied ?? 0)) * 100) === amount;
              if (amountMatches) {
                const { finalizePaidOrder } = await import("@/lib/paid-order.server");
                const outcome = await finalizePaidOrder(order.id, reference, amount! / 100);
                if (outcome === "blocked") return new Response("Payment requires review", { status: 409 });
              }
            }
          }
        }
        return new Response("ok");
      },
    },
  },
});
