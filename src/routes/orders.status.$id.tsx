import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  Package,
  Truck,
  Home,
  Store,
  CreditCard,
  Ban,
  ChevronLeft,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";

export const Route = createFileRoute("/orders/status/$id")({
  component: ItemStatus,
  head: () => ({ meta: [{ title: "Order Status History – Kivora Ghana" }] }),
});

const LABELS: Record<string, string> = {
  pending_payment: "Awaiting Payment",
  placed: "Order Placed",
  pending_confirmation: "Pending Confirmation",
  waiting_to_be_shipped: "Waiting to be Shipped",
  shipped: "Shipped",
  available_for_pickup: "Available for Pickup",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

const STATUS_DESCRIPTIONS: Record<string, string> = {
  pending_payment: "Payment is pending. Please complete payment to proceed.",
  placed: "Your order has been received and is being processed.",
  pending_confirmation: "We are verifying your order details and stock availability.",
  waiting_to_be_shipped: "Your package is being prepared and packed for shipment.",
  shipped: "Your package is on its way.",
  available_for_pickup: "Your package has arrived at the pickup station.",
  delivered: "Your package has been delivered. Enjoy your purchase!",
  cancelled: "This order was cancelled.",
};

const STATUS_ICONS: Record<string, React.ReactNode> = {
  pending_payment: <CreditCard size={18} />,
  placed: <Package size={18} />,
  pending_confirmation: <Clock size={18} />,
  waiting_to_be_shipped: <Package size={18} />,
  shipped: <Truck size={18} />,
  available_for_pickup: <Store size={18} />,
  delivered: <Home size={18} />,
  cancelled: <Ban size={18} />,
};

function ItemStatus() {
  const { id } = Route.useParams();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["order-history", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_status_history")
        .select("status, created_at")
        .eq("order_id", id)
        .order("created_at", { ascending: true });

      if (error) throw error;
      return data ?? [];
    },
    refetchInterval: 15000,
  });

  if (isLoading) {
    return (
      <div>
        <PageHeader title="Status History" />
        <div className="p-6 space-y-3">
          <div className="h-4 w-40 bg-muted rounded animate-pulse" />
          <div className="h-4 w-32 bg-muted rounded animate-pulse" />
          <div className="h-4 w-48 bg-muted rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <PageHeader title="Status History" />
        <div className="p-6 text-center">
          <p className="text-sm text-destructive font-medium">Failed to load order status history.</p>
          <button type="button" onClick={() => refetch()} className="mt-3 min-h-11 rounded-xl border border-border px-4 text-sm font-semibold">Try again</button>
        </div>
      </div>
    );
  }

  const history = data ?? [];

  const latest = history[history.length - 1];

  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl px-3 pb-8 pt-4 sm:px-6">
      <div className="mb-4 flex items-center gap-3"><Link to="/orders/$id" params={{id}} aria-label="Back to order details" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-card"><ChevronLeft size={22}/></Link><div><h1 className="font-display text-2xl font-bold">Tracking history</h1><p className="text-xs text-muted-foreground">Recorded order status updates</p></div></div>

      {/* Header summary */}
      <header className="rounded-2xl border border-border bg-card p-4">
        <p className="text-xs text-muted-foreground uppercase tracking-wide font-semibold">Tracking ID</p>
        <p className="text-sm font-mono font-semibold mt-1 break-all" aria-label={`Order identifier ${id}`}>
          {id}
        </p>
        {latest && (
          <div className="mt-3 flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Current status:</span>
            <span className="inline-block px-2.5 py-1 text-xs font-bold rounded-full bg-primary-soft text-primary">
              {LABELS[latest.status] ?? latest.status.toUpperCase()}
            </span>
          </div>
        )}
        <p className="text-xs text-muted-foreground mt-2">
          {history.length} status update{history.length !== 1 ? "s" : ""} tracked
        </p>
      </header>

      <section aria-label="Order status timeline" className="mt-4 rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-4 text-sm font-bold">Status timeline</h2>
        {history.length === 0 ? (
          <div className="text-center py-8" role="status">
            <Clock size={40} className="text-muted-foreground/30 mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">No status updates yet.</p>
            <p className="text-xs text-muted-foreground mt-1">Check back later for updates on your order.</p>
          </div>
        ) : (
          <ol className="relative" aria-label="Chronological status updates">
            {history.map((h, i) => {
              const isLast = i === history.length - 1;
              const isFirst = i === 0;
              const isDelivered = h.status === "delivered";
              const isCancelled = h.status === "cancelled";
              const label = LABELS[h.status] ?? h.status.toUpperCase();
              const dateObj = new Date(h.created_at);
              const dateStr = dateObj.toLocaleDateString("en-GB", {
                weekday: "short",
                day: "numeric",
                month: "short",
                year: "numeric",
              });
              const timeStr = dateObj.toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
              });

              return (
                <li
                  key={i}
                  className="relative flex min-w-0 gap-3"
                  aria-label={`${label} on ${dateStr} at ${timeStr}`}
                  aria-current={isLast ? "step" : undefined}
                >
                  {/* Timeline column */}
                  <div className="flex flex-col items-center shrink-0" aria-hidden="true">
                    {!isFirst && <div className="w-0.5 h-3 bg-border" />}
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center border-2 transition-colors ${
                        isDelivered
                          ? "border-success bg-success text-success-foreground"
                          : isCancelled
                          ? "border-destructive bg-destructive text-destructive-foreground"
                          : isLast
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-success bg-success text-success-foreground"
                      }`}
                    >
                      {isDelivered || isCancelled ? (
                        STATUS_ICONS[h.status]
                      ) : (
                        <CheckCircle2 size={18} strokeWidth={2.5} />
                      )}
                    </div>
                    {!isLast && (
                      <div className="w-0.5 flex-1 bg-border mt-1" style={{ minHeight: 24 }} />
                    )}
                  </div>

                  {/* Content */}
                  <div className={`min-w-0 ${isLast ? "pb-0" : "pb-6"}`}>
                    <span
                      className={`inline-block px-2.5 py-1 text-xs font-bold rounded-full ${
                        isDelivered
                          ? "bg-success/10 text-success"
                          : isCancelled
                          ? "bg-destructive/10 text-destructive"
                          : isLast
                          ? "bg-primary-soft text-primary"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {label}
                    </span>

                    <p className="text-sm text-foreground mt-1.5 font-medium">
                      {STATUS_DESCRIPTIONS[h.status] ?? "Status updated."}
                    </p>

                    <time
                      dateTime={dateObj.toISOString()}
                      className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground"
                    >
                      <Clock size={11} aria-hidden="true" />
                      <span>{dateStr} at {timeStr}</span>
                    </time>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Back link */}
      <div className="px-4 mt-2">
        <Link
          to="/orders/$id"
          params={{ id }}
          className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary"
        >
          <ChevronLeft size={16} aria-hidden="true" /> Back to Order Details
        </Link>
      </div>
    </div>
  );
}
