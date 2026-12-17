import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { PackageCheck, RefreshCw } from "lucide-react";
import { PaymentResultScreen, ResultRow } from "@/components/PaymentResultScreen";
import { verifyPaystackPayment } from "@/lib/paystack.functions";
import { checkMoolrePayment } from "@/lib/moolre.functions";
// Payment status pages may be reopened after the customer has added unrelated items.

export const Route = createFileRoute("/payment/callback")({
  component: PaymentCallback,
  head: () => ({ meta: [
    { title: "Payment status – Kivora Ghana" },
    { name: "description", content: "Your secure Kivora payment confirmation." },
    { name: "robots", content: "noindex" },
  ] }),
  validateSearch: (s: Record<string, unknown>): { ref: string; provider: "moolre" | "paystack"; order: string; history?: boolean } => ({
    ref: typeof s.ref === "string" ? s.ref : (typeof s.reference === "string" ? s.reference : ""),
    provider: s.provider === "moolre" ? "moolre" as const : "paystack" as const,
    order: typeof s.order === "string" ? s.order : "",
    history: s.history === "1" || s.history === 1 || s.history === true ? true : undefined,
  }),
});

function PaymentCallback() {
  const { ref, provider, order, history } = Route.useSearch();
  const router = useRouter();
  const verifyPaystack = useServerFn(verifyPaystackPayment);
  const verifyMoolre = useServerFn(checkMoolrePayment);
  // Server function identity changes must not restart the status deadline.
  const verifyMoolreRef = useRef(verifyMoolre);
  const verifyPaystackRef = useRef(verifyPaystack);
  verifyMoolreRef.current = verifyMoolre;
  verifyPaystackRef.current = verifyPaystack;
  const [state, setState] = useState<"loading" | "paid" | "failed" | "review">("loading");
  const [retry, setRetry] = useState(0);
  const [orderId, setOrderId] = useState<string | null>(order || null);
  const [message, setMessage] = useState("We're securely checking your payment. Please keep this page open.");

  useEffect(() => {
    setState("loading");
    setOrderId(order || null);
    setMessage(history && provider === "moolre" ? "Checking your previous payment. No new payment will be requested." : "Checking your payment with the provider.");
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const finish = (next: "paid" | "failed" | "review", detail: string) => {
      if (!active) return;
      active = false;
      if (timer) clearTimeout(timer);
      if (deadline) clearTimeout(deadline);
      setMessage(detail);
      setState(next);
    };

    const run = async () => {
      if (provider === "moolre") {
        if (!order) {
          setMessage("We couldn't find the order linked to this payment.");
          setState("failed");
          return;
        }
        // Independent watchdog also covers a server function that never resolves.
        deadline = setTimeout(() => finish("review", "The payment status check did not return a definitive result. Check your transaction history or contact Kivora support before trying again."), history ? 20_000 : 180_000);
        const poll = async () => {
          if (!active) return;
          try {
            const result = await verifyMoolreRef.current({ data: { order_id: order } });
            if (!active) return;
            if (result.status === "paid") {
              setOrderId(order);
              finish("paid", "Your payment has been confirmed and your order is now being prepared.");
              return;
            }
            if (result.status === "review") {
              setOrderId(order);
              finish("review", result.reason ?? "Payment requires support review. Do not pay again.");
              return;
            }
            if (result.status === "failed") {
              finish("failed", result.reason ?? "The payment was not completed. Check your payment history before trying again.");
              return;
            }
          } catch {
            // Never treat network errors as proof of payment failure.
          }
          if (!active) return;
          if (history) {
            finish("review", "The provider did not confirm a final status for this previous payment. It has not been marked as failed or paid by this screen. Check the provider's transaction history or contact Kivora support.");
            return;
          }
          timer = setTimeout(poll, 4000);
        };
        await poll();
        return;
      }

      if (!ref) {
        setMessage("We couldn't find a payment reference to verify.");
        setState("failed");
        return;
      }
      try {
        const result = await verifyPaystackRef.current({ data: { reference: ref } });
        if (!active) return;
        setState(result.status);
        setOrderId(result.order_id ?? null);
        setMessage(result.status === "paid"
          ? "Your payment has been confirmed and your order is now being prepared."
          : result.status === "review" ? "Your payment needs further verification. Please check the order and contact Kivora support before paying again." : "The payment was not completed. Check your transaction history before trying again.");
      } catch {
        if (!active) return;
        setMessage("We couldn't verify this payment right now. Please contact Kivora support before paying again.");
        setState("review");
      }
    };

    void run();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (deadline) clearTimeout(deadline);
    };
  }, [provider, order, ref, history, retry]);

  const openOrder = () => orderId
    ? router.navigate({to:"/orders/$id",params:{id:orderId},search:{placed:undefined}})
    : router.navigate({to:"/orders"});
  return <PaymentResultScreen kind={state} message={message}
    summary={state!=="loading"&&orderId?<ResultRow label="Order reference">{orderId.slice(0,8).toUpperCase()}</ResultRow>:undefined}
    notice={state==="failed"||state==="review"?<><p className="font-bold">Was money deducted?</p><p className="mt-1 text-muted-foreground">Do not submit another payment until you check your Mobile Money transaction history and confirm the status of your original order. Contact Kivora support if you need help.</p></>:state==="loading"?<p className="text-muted-foreground">We are checking the payment with the provider. You can also leave this page and check your order later.</p>:undefined}>
    {state==="loading"?<button type="button" onClick={openOrder} className="min-h-12 w-full rounded-md border border-border bg-card text-base font-medium">Leave and view my order{orderId?"":"s"}</button>:<>
      <button type="button" onClick={openOrder} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-base font-bold text-primary-foreground"><PackageCheck size={20}/>{orderId?"View order details":"View my orders"}</button>
      {(state==="failed"||state==="review")&&<button type="button" onClick={()=>setRetry(n=>n+1)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-md border border-border bg-card text-base font-medium"><RefreshCw size={18}/> Check payment status again</button>}
      <button type="button" onClick={()=>router.navigate({to:"/"})} className="min-h-12 w-full rounded-md border border-border bg-card text-base font-medium">{state==="paid"?"Continue shopping":"Back to Kivora"}</button>
    </>}
  </PaymentResultScreen>;
}
