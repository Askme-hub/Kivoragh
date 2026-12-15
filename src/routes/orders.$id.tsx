import { PaymentResultScreen, ResultRow } from "@/components/PaymentResultScreen";
import { CustomerShopCollection } from "@/components/ShopCollection";
import {InstantMasterPayment} from "@/components/InstantPickupPayment";
import { PickupPaymentRecovery } from "@/components/PickupQuotePayment";
import { PickupCustomerCollection } from "@/components/PickupCustomerCollection";
import { OrderTracking } from "@/components/OrderTracking";
import { customerOrderStatus, orderDate, orderMoney, orderStatusLabel, orderStatusTone, recordedStatusDate } from "@/lib/order-presentation";
import { createFileRoute, Link } from "@tanstack/react-router";
import { DestinationLink } from "@/components/DestinationLink";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/PageHeader";
import { useShop } from "@/lib/store";
import { toProduct, type DbProduct } from "@/lib/products";
const formatGHC = (amount: number) => `GH₵ ${Number(amount).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
import {
  RefreshCw,
  ArrowLeft,
  MapPin,
  CheckCircle2,
  Circle,
  Clock,
  Package,
  Truck,
  Home,
  Store,
  CreditCard,
  ChevronRight,
  Ban,
} from "lucide-react";

export const Route = createFileRoute("/orders/$id")({
  validateSearch: (search: Record<string, unknown>): { placed?: boolean } => ({ placed: search.placed === true || search.placed === "true" ? true : undefined }),
  component: OrderDetails,
  head: () => ({ meta: [{ title: "Order Details – Kivora Ghana" }, { name: "description", content: "Review your Kivora order, payment summary, delivery address and progress." }, { property: "og:title", content: "Order Details – Kivora Ghana" }, { property: "og:description", content: "Your Kivora order items, payment and delivery progress." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

const STATUS_FLOW = [
  "pending_payment",
  "placed",
  "pending_confirmation",
  "waiting_to_be_shipped",
  "shipped",
  "available_for_pickup",
  "delivered",
];

const STATUS_NAMES: Record<string, string> = {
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
  pending_payment: "Complete your payment to confirm this order.",
  placed: "Your order has been received and is being processed.",
  pending_confirmation: "We are verifying your order details.",
  waiting_to_be_shipped: "Your package is being prepared for dispatch.",
  shipped: "Your package is on the way to the destination.",
  available_for_pickup: "Your package is ready for pickup at the station.",
  delivered: "Your package has been delivered successfully.",
  cancelled: "This order has been cancelled.",
};

const FOOD_STATUS_NAMES: Record<string, string> = {
  placed: "Order Received",
  accepted: "Order Accepted",
  preparing: "Preparing Your Order",
  ready_for_pickup: "Ready for Pickup",
  out_for_delivery: "Out for Delivery",
  completed: "Food Order Completed",
};

const FOOD_STATUS_DESCRIPTIONS: Record<string, string> = {
  placed: "Your food order has been received and is waiting for the seller.",
  accepted: "The food seller has accepted your order.",
  preparing: "The food seller is preparing your order.",
  ready_for_pickup: "Your food order is ready. You can collect it from the seller.",
  out_for_delivery: "Your food order is on its way to you.",
  completed: "Your food order has been completed. Thank you for ordering with Kivora.",
};

const STATUS_ICONS: Record<string, React.ReactNode> = {
  pending_payment: <CreditCard size={16} />,
  placed: <Package size={16} />,
  pending_confirmation: <Clock size={16} />,
  waiting_to_be_shipped: <Package size={16} />,
  shipped: <Truck size={16} />,
  available_for_pickup: <Store size={16} />,
  delivered: <Home size={16} />,
  cancelled: <Ban size={16} />,
  completed: <CheckCircle2 size={16} />,
};

function StatusBadge({ status }: { status: string }) {
  const isSuccess = status === "delivered" || status === "completed";
  const isWarning = status === "pending_payment" || status === "pending_confirmation";
  const isDanger = status === "cancelled";

  const base = "inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold";
  const color = isSuccess
    ? "bg-success/10 text-success"
    : isDanger
    ? "bg-destructive/10 text-destructive"
    : isWarning
    ? "bg-accent text-accent-foreground"
    : "bg-primary-soft text-primary";

  return (
    <span className={`${base} ${color}`}>
      {STATUS_ICONS[status] ?? <Circle size={14} />}
      {STATUS_NAMES[status] ?? FOOD_STATUS_NAMES[status] ?? status.replaceAll("_", " ")}
    </span>
  );
}

const CANCELLABLE = ["pending_payment", "placed", "pending_confirmation"];

function CancelBlock({ order, foodStatus }: { order: any; foodStatus?: string | null }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const storeCreditApplied = Number(order.store_credit_applied ?? 0);
  const externalRefund = Math.max(0, Number(order.amount_paid ?? order.total) - storeCreditApplied);
  const prepaid = order.payment_method !== "cod" && order.payment_method !== "pay_on_collection" && order.payment_status === "paid" && externalRefund > 0;
  if (order.status === "cancelled") {
    if (order.refund_status === "pending")
      return (
        <div className="mx-4 mt-3 p-3 rounded-lg bg-warning-soft text-warning-ink text-sm">
          Refund of {formatGHC(externalRefund)} is being processed to your original payment account within 2 working business days. {storeCreditApplied > 0 ? `Your ${formatGHC(storeCreditApplied)} Store Credit has been returned to your Kivora balance.` : ""}
        </div>
      );
    if (order.refund_status === "refunded")
      return (
        <div className="mx-4 mt-3 p-3 rounded-lg bg-success-soft text-success-ink text-sm">
          Refund of {formatGHC(externalRefund)} completed{order.refunded_at ? ` on ${new Date(order.refunded_at).toLocaleDateString()}` : ""}. {storeCreditApplied > 0 ? `${formatGHC(storeCreditApplied)} Store Credit was returned to your Kivora balance.` : ""}
        </div>
      );
    if (storeCreditApplied > 0)
      return <div className="mx-4 mt-3 p-3 rounded-lg bg-success-soft text-success-ink text-sm">{formatGHC(storeCreditApplied)} Store Credit has been returned to your Kivora balance.</div>;
    return null;
  }
  const shippedItem = (order.order_items ?? []).some((i: any) => i.fulfillment_status === "shipped" || i.fulfillment_status === "delivered");
  const foodOrderInProgress = Boolean(foodStatus && foodStatus !== "placed");
  if (foodStatus === "completed")
    return (
      <p className="mx-4 mt-3 text-xs text-success text-center">
        This food order has been completed and delivered. It can no longer be cancelled.
      </p>
    );
  if (!CANCELLABLE.includes(order.status) || shippedItem || foodOrderInProgress)
    return (
      <p className="mx-4 mt-3 text-xs text-muted-foreground text-center">
        This order is already being prepared, dispatched or fulfilled, so it can't be cancelled. Need help? Contact Support.
      </p>
    );
  const cancel = async () => {
    const msg = prepaid
      ? `Cancel this order? Your refund of ${formatGHC(externalRefund)} will be sent within 2 working business days.${storeCreditApplied > 0 ? ` ${formatGHC(storeCreditApplied)} Store Credit will return to your Kivora balance.` : ""}`
      : "Cancel this order?";
    if (!confirm(msg)) return;
    setBusy(true);
    const { data: refund, error } = await supabase.rpc("buyer_cancel_order", { _order_id: order.id });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(refund === "pending" ? "Order cancelled. Refund within 2 working business days." : "Order cancelled.");
    qc.invalidateQueries({ queryKey: ["order", order.id] });
    qc.invalidateQueries({ queryKey: ["orders"] });
  };
  return (
    <div className="px-4 mt-3">
      <Button variant="ghost"
        onClick={cancel}
        disabled={busy}
        className="w-full border border-destructive text-destructive font-bold py-3 rounded-lg disabled:opacity-50"
      >
        {busy ? "Cancelling…" : "Cancel order"}
      </Button>
      {prepaid && (
        <p className="text-xs text-muted-foreground mt-1 text-center">
          Paid online: refunds are made within 2 working business days.
        </p>
      )}
    </div>
  );
}

function OrderDetails() {
  const { placed } = Route.useSearch();
  const { id } = Route.useParams();
  const addToCart = useShop((s) => s.addToCart);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["order", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("*, order_items(*), order_status_history(status, created_at)")
        .eq("id", id)
        .single();
      if (error) throw error;
      return data;
    },
    refetchInterval: 5000,
    refetchOnWindowFocus: true,
  });

  const { data: foodOrderDetails, isLoading: isFoodOrderDetailsLoading, isError: foodDetailsError } = useQuery({
    queryKey: ["food-order-details", id],
    enabled: Boolean(data),
    queryFn: async () => {
      const { data: details, error } = await (supabase as any)
        .from("food_order_details")
        .select("fulfillment_method, requested_for, preparation_minutes, status, created_at, accepted_at, preparing_at, ready_at, dispatched_at, completed_at")
        .eq("order_id", id)
        .maybeSingle();
      if (error) throw error;
      return details;
    },
    refetchInterval: 5000,
    refetchOnWindowFocus: true,
  });

  // Resolve grouped membership through the owner-scoped database workspace.
  const groupQuery = useQuery({
    queryKey: ["order-master-payment", id, data?.user_id],
    enabled: Boolean(data),
    retry: false,
    queryFn: async () => {
      const { data: workspace, error } = await (supabase as any).rpc("pickup_customer_payment_workspace", { _order_id: id });
      if (error) throw error;
      return workspace as { grouped?: boolean; group_id?: string; master_payment?: { group_number?: string; payment_status?: string; total?: number; paid_order_count?: number; order_count?: number; orders?: { order_id: string; order_number: string; shop_name?: string; total: number; payment_status: string; pickup_station?: string }[] } };
    },
    refetchInterval: 15000,
  });

  const productIds: string[] = (data?.order_items ?? []).map((i: any) => i.product_id).filter(Boolean);
  const { data: stockMap } = useQuery({
    queryKey: ["order-stock", id, productIds.join(",")],
    enabled: productIds.length > 0,
    queryFn: async () => {
      const { data: rows } = await supabase
        .from("products")
        .select("id, name, stock, price, old_price, image_url, seller_id, category, description, discount")
        .in("id", productIds)
        .eq("approval_status", "approved");
      return Object.fromEntries((rows ?? []).map(r => [r.id, toProduct(r as DbProduct)]));
    },
  });

  if (isLoading)
    return (
      <div>
        <PageHeader title="Order Details" />
        <div className="p-6">
          <div className="h-4 w-32 bg-muted rounded animate-pulse mb-3" />
          <div className="h-3 w-48 bg-muted rounded animate-pulse" />
        </div>
      </div>
    );
  if (!data)
    return (
      <div>
        <PageHeader title="Order Details" />
        <div className="mx-auto max-w-lg p-6 text-center"><p className="text-sm font-semibold">{isError ? "Unable to load this order." : "Order not found."}</p><button type="button" onClick={() => refetch()} className="mt-3 min-h-11 rounded-xl border border-border px-4 text-sm font-semibold">Try again</button><Link to="/orders" className="mt-3 block text-sm font-semibold text-primary">Back to orders</Link></div>
      </div>
    );

  const cancelled = data.status === "cancelled";
  const confirmedPaid=data.payment_status==="paid";
  const confirmedCash=data.payment_status==="pending"&&["cod","pay_on_collection"].includes(data.payment_method)&&["placed","processing","pending_confirmation","waiting_to_be_shipped","shipped","available_for_pickup"].includes(data.status);
  if(placed&&!cancelled&&!["pending_payment","returned","refunded"].includes(data.status)&&data.refund_status!=="refunded"&&(confirmedPaid||confirmedCash)) {
    const pickup=data.delivery_type==="pickup";
    const due=Math.max(0,Number(data.total)-Number(data.store_credit_applied??0));
    return <PaymentResultScreen kind={confirmedPaid?"paid":"placed"} message={confirmedPaid?"Thank you for shopping with Kivora. Your payment is confirmed and your order has been received.":"Thank you for shopping with Kivora. Your order has been received. Pay the remaining amount "+(pickup?"at the seller’s shop.":"when your order arrives.")}
      summary={<>
        <ResultRow label="Order number">#{data.order_number}</ResultRow>
        <ResultRow label="Placed on">{orderDate(data.created_at)??"Not available"}</ResultRow>
        <ResultRow label="Items">{data.item_count}</ResultRow>
        <ResultRow label="Delivery method">{pickup?"Shop pickup":"Door delivery"}</ResultRow>
        {pickup&&data.pickup_station&&<ResultRow label="Collection location">{data.pickup_station}</ResultRow>}
        {!pickup&&data.estimated_delivery_date&&<ResultRow label="Estimated delivery">{orderDate(data.estimated_delivery_date+"T00:00:00Z")}</ResultRow>}
        <ResultRow label="Payment status"><span className={confirmedPaid?"text-success":""}>{confirmedPaid?"Paid":pickup?"Pay on collection":"Pay on delivery"}</span></ResultRow>
        {Number(data.store_credit_applied??0)>0&&<ResultRow label="Store credit applied">{formatGHC(Number(data.store_credit_applied))}</ResultRow>}
        <div className="border-t border-border pt-3"><ResultRow label="Order total"><span className="text-xl font-bold">{formatGHC(Number(data.total))}</span></ResultRow></div>
        {!confirmedPaid&&<ResultRow label="Amount due">{formatGHC(due)}</ResultRow>}
      </>}
      notice={confirmedCash&&pickup?<p>Only generate your collection code after receiving your order and paying the seller.</p>:<div className="flex gap-3"><Package size={23} className="shrink-0 text-primary"/><div><p className="font-medium">What happens next?</p><p className="mt-1 text-muted-foreground">Follow your order in Order Details for the latest preparation, delivery or collection updates.</p></div></div>}>
      <Button asChild className="min-h-12 w-full rounded-md text-base"><Link to="/orders/$id" params={{id:data.id}} search={{placed:undefined}} replace>View order details</Link></Button>
      <Button asChild variant="outline" className="min-h-12 w-full rounded-md bg-card text-base"><Link to="/">Continue shopping</Link></Button>
    </PaymentResultScreen>;
  }

  const displayStatus = ["cancelled", "pending_payment"].includes(data.status) ? data.status : (foodOrderDetails?.status ?? data.status);
  const activeStatusFlow = foodOrderDetails && !["cancelled", "pending_payment"].includes(data.status)
    ? foodOrderDetails.fulfillment_method === "pickup"
      ? ["placed", "accepted", "preparing", "ready_for_pickup", "completed"]
      : ["placed", "accepted", "preparing", "out_for_delivery", "completed"]
    : STATUS_FLOW.filter(s => (s !== "pending_payment" || data.payment_method !== "cod" || data.status === "pending_payment") && (s !== "available_for_pickup" || data.delivery_type === "pickup"));
  const currentIdx = activeStatusFlow.indexOf(displayStatus);
  const history: { status: string; created_at: string }[] = (data.order_status_history ?? [])
    .slice()
    .sort((a: any, b: any) => +new Date(a.created_at) - +new Date(b.created_at));
  const historyMap = new Map(history.map((h) => [h.status, h.created_at]));
  if (foodOrderDetails) {
    const foodTimestamps: Record<string, string | null> = {
      placed: foodOrderDetails.created_at,
      accepted: foodOrderDetails.accepted_at,
      preparing: foodOrderDetails.preparing_at,
      ready_for_pickup: foodOrderDetails.ready_at,
      out_for_delivery: foodOrderDetails.dispatched_at,
      completed: foodOrderDetails.completed_at,
    };
    Object.entries(foodTimestamps).forEach(([status, timestamp]) => {
      if (timestamp) historyMap.set(status, timestamp);
    });
  }

  const subtotal = Number(data.total) - Number(data.shipping_fee ?? 0) + Number(data.discount ?? 0);
  const referenceStatus=customerOrderStatus(data,displayStatus);
  const statusDate=orderDate(recordedStatusDate(referenceStatus,data)??historyMap.get(displayStatus));
  const paymentLabels:Record<string,string>={moolre:"Mobile Money (Moolre)",momo:"Mobile Money",mobile_money:"Mobile Money",paystack:"Online payment (Paystack)",cod:"Pay on Delivery",pay_on_collection:"Pay on Collection",store_credit:"Kivora Store Credit",online:"Online payment"};
  const paymentLabel=paymentLabels[data.payment_method]??data.payment_method.replaceAll("_"," ");
  const deliveredAt=historyMap.get("delivered");
  const returnEnd=deliveredAt?new Date(new Date(deliveredAt).getTime()+7*24*3600_000):null;
  const returnText=referenceStatus==="refunded"?"Refund recorded for this order.":cancelled?"This order was cancelled.":foodOrderDetails?"Food returns are subject to the product eligibility rules.":returnEnd&&Number.isFinite(returnEnd.getTime())&&returnEnd.getTime()<Date.now()?"The standard 7-day return window ended on "+orderDate(returnEnd.toISOString())+".":"Return eligibility depends on the product and delivery status.";

  return (
    <div className="reference-order-detail mx-auto w-full min-w-0 max-w-4xl px-3 pb-8 pt-4 sm:px-6">
      <div className="reference-orders-title mb-4 flex items-center gap-3"><Link to="/orders" aria-label="Back to orders" className="hidden h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-card md:grid"><ArrowLeft size={20}/></Link><div className="min-w-0 flex-1"><h1 className="text-2xl font-bold">Order Details</h1><p className="hidden text-xs text-muted-foreground md:block">Track your purchase</p></div><button type="button" aria-label="Refresh order" disabled={isFetching} onClick={() => refetch()} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-card"><RefreshCw size={17} className={isFetching ? "animate-spin" : ""}/></button></div>

      <section className="reference-order-overview bg-card px-4 py-3">
        <h2 className="break-all text-base font-medium">Order #{data.order_number}</h2>
        <p className="mt-1 text-sm text-muted-foreground">Placed on: {orderDate(data.created_at)}</p>
        <p className="text-sm text-muted-foreground">N° of items: {data.item_count}</p>
        <p className="text-sm text-muted-foreground">Total: {orderMoney(Number(data.total))}</p>
      </section>

      {/* Order items */}
      <div className="reference-order-items mt-4 overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-bold">
          Items in your order
        </div>

        {data.order_items?.map((it: any) => (
          <div key={it.id} className="reference-order-item border-b border-border bg-card last:border-b-0">
            <div className="reference-order-item-state px-4 py-2"><span className={"reference-order-status "+orderStatusTone(referenceStatus)}>{orderStatusLabel(referenceStatus)}</span>{statusDate&&<p className="mt-1 font-medium">On {statusDate}</p>}</div>
            <div className="reference-order-item-product p-3 flex gap-3">
              <div className="reference-order-photo w-20 h-20 bg-muted rounded-lg shrink-0 overflow-hidden">
                {it.image_url ? (
                  <img
                    src={it.image_url}
                    alt={it.name}
                    loading="lazy"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                    <Package size={24} />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="line-clamp-2 break-words text-sm font-normal">{it.name}</p>
                <p className="mt-2 text-sm text-muted-foreground">Qty: {it.qty}</p>
                <p className="font-bold mt-1 text-sm">
                  {orderMoney(Number(it.price))}
                  {it.old_price && (
                    <span className="line-through text-muted-foreground text-xs ml-2">
                      {orderMoney(Number(it.old_price))}
                    </span>
                  )}
                </p>
              </div>
            </div>
            <Link to="/orders/status/$id" params={{id:data.id}} className="reference-order-history-link flex min-h-12 items-center justify-center border-y border-border text-base font-medium text-primary">See Status History</Link>
            {(() => {
              const live = it.product_id ? stockMap?.[it.product_id] : undefined;
              const unavailable = !it.product_id || !live || (live.stock ?? 0) <= 0;
              return (
                <Button variant="ghost"
                  disabled={unavailable}
                  onClick={() => {
                    if (!live || (live.stock ?? 0) <= 0) return toast.error("Sorry, this item is out of stock.");
                    const ok = addToCart(live);
                    if (ok === false) toast.error(`Only ${live.stock} left — you already have the maximum in your cart.`);
                    else toast.success("Added to cart");
                  }}
                  className="m-3 mt-0 w-[calc(100%-1.5rem)] min-h-11 rounded-xl bg-primary-soft text-primary font-bold py-3 flex items-center justify-center gap-2 hover:bg-primary hover:text-primary-foreground disabled:bg-muted disabled:text-muted-foreground"
                >
                  <RefreshCw size={16} /> {unavailable ? "Out of stock" : "Buy Again"}
                </Button>
              );
            })()}
          </div>
        ))}
      </div>

      <div className="reference-order-return mt-2 flex items-start gap-2 bg-card px-4 py-4 text-sm text-muted-foreground"><Package size={20} className="shrink-0"/><p>{returnText} <Link to="/returns" className="reference-order-policy">Access our Return Policy.</Link></p></div>

      {groupQuery.data?.grouped && groupQuery.data.master_payment && (() => {
        const master = groupQuery.data.master_payment;
        const status = master.payment_status || "unknown";
        const labels: Record<string, string> = {
          paid: "Paid", review: "Requires support review", awaiting_payment: "Awaiting payment",
          payment_pending: "Payment pending", verified_pending_finalization: "Payment received — confirming orders",
          cash_on_delivery: "Pay on delivery", partially_paid: "Partially paid", cancelled: "Cancelled",
          partially_cancelled: "Partially cancelled",
        };
        return (
          <section className="mt-4 overflow-hidden rounded-2xl border border-border bg-card">
            <div className="flex items-start gap-3 border-b border-border p-4">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><CreditCard size={20}/></div>
              <div className="min-w-0 flex-1"><h2 className="font-semibold">Master checkout</h2><p className="break-all text-xs text-muted-foreground">{master.group_number}</p></div>
              <button type="button" aria-label="Refresh master checkout" disabled={groupQuery.isFetching} onClick={() => groupQuery.refetch()} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-border"><RefreshCw size={16} className={groupQuery.isFetching ? "animate-spin" : ""}/></button>
            </div>
            <div className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm text-muted-foreground">Master total</span><span className="text-lg font-bold">{formatGHC(Number(master.total ?? 0))}</span></div>
              <div className="rounded-lg bg-muted p-3 text-sm"><p className="font-semibold">{labels[status] || "Check with Kivora support"}</p><p className="mt-1 text-xs text-muted-foreground">{master.paid_order_count ?? 0} of {master.order_count ?? 0} seller orders paid.</p></div>
              {master.orders?.map(child => <Link key={child.order_id} to="/orders/$id" params={{id: child.order_id}} className="flex items-center gap-3 rounded-lg border border-border p-3"><Store size={18} className="shrink-0 text-primary"/><div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{child.shop_name || child.order_number}</p><p className="break-words text-xs text-muted-foreground">{child.pickup_station || child.order_number} · {child.payment_status}</p></div><span className="shrink-0 text-xs font-semibold">{formatGHC(child.total)}</span><ChevronRight size={14}/></Link>)}
              <p className="text-xs text-muted-foreground">Manage payment or refund questions through the master checkout. Do not pay individual seller orders again.</p>
            </div>
          </section>
        );
      })()}

      {data.estimated_delivery_date&&!cancelled&&<section className="mt-3 bg-card p-4"><p className="text-sm text-muted-foreground">Original estimated delivery date</p><p className="mt-1 text-xl font-bold">{new Intl.DateTimeFormat("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"Africa/Accra"}).format(new Date(data.estimated_delivery_date+"T00:00:00Z"))}</p><p className="mt-1 text-sm text-muted-foreground">This is the estimate saved when you placed the order.</p></section>}
      {data.payment_method==="pay_on_collection"&&data.payment_status==="pending"&&["placed","processing"].includes(data.status)&&!isFoodOrderDetailsLoading&&!foodDetailsError&&(!foodOrderDetails||foodOrderDetails.status==="ready_for_pickup")&&<CustomerShopCollection key={data.id} orderId={data.id} total={Number(data.total)}/>}
      <OrderTracking orderId={data.id} userId={data.user_id} />
      {groupQuery.isSuccess&&groupQuery.data?.grouped&&groupQuery.data.group_id&&<InstantMasterPayment key={data.user_id+":"+groupQuery.data.group_id} accountId={data.user_id} groupId={groupQuery.data.group_id} onChanged={()=>{void groupQuery.refetch();}}/>}
      {data.delivery_type==="pickup"&&data.payment_method!=="pay_on_collection"&&<PickupPaymentRecovery key={data.id} orderId={data.id} accountId={data.user_id}/>}
      {data.delivery_type==="pickup"&&data.payment_method!=="pay_on_collection"&&<PickupCustomerCollection key={data.id} orderId={data.id} ownerId={data.user_id}/> }

      {/* Payment summary */}
      <div className="reference-order-payment mt-4 min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
        <div className="px-4 py-3 border-b border-border flex items-center gap-2 font-bold text-sm">
          Payment
        </div>
        <div className="px-4 py-4 space-y-2 text-sm"><div className="border-b border-border pb-2"><h3 className="text-base font-medium">Payment Method</h3><p className="mt-1">{paymentLabel}</p></div><h3 className="text-base font-medium">Payment Details</h3>
          <div className="flex flex-wrap justify-between gap-2">
            <span className="text-muted-foreground">Items total:</span>
            <span>{orderMoney(subtotal)}</span>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <span className="text-muted-foreground">Delivery Fees:</span>
            <span className={Number(data.shipping_fee ?? 0) === 0 ? "text-success font-semibold" : ""}>
              {Number(data.shipping_fee ?? 0) === 0 ? "FREE" : orderMoney(Number(data.shipping_fee))}
            </span>
          </div>
          {Number(data.discount ?? 0) > 0 && (
            <div className="flex justify-between text-success">
              <span>Promotion Discount:</span>
              <span className="font-semibold">-{orderMoney(Number(data.discount))}</span>
            </div>
          )}
          <div className="pt-2 mt-2 border-t border-border flex justify-between items-center">
            <span className="font-bold">Total:</span>
            <span className="font-extrabold text-lg">{orderMoney(Number(data.total))}</span>
          </div>
          {Number(data.store_credit_applied ?? 0) > 0 && <div className="flex justify-between text-sm text-success"><span>Kivora Store Credit</span><span className="font-semibold">−{orderMoney(Number(data.store_credit_applied))}</span></div>}
          {data.payment_method === "cod" && Number(data.store_credit_applied ?? 0) > 0 && <div className="flex justify-between font-semibold"><span>Amount due on delivery</span><span>{orderMoney(Math.max(0, Number(data.total) - Number(data.store_credit_applied)))}</span></div>}
          <div className="pt-1 flex justify-between text-xs">
            <span className="text-muted-foreground">Payment Status</span>
            <span
              className={`font-bold ${
                data.payment_status === "paid"
                  ? "text-success"
                  : data.payment_status === "failed"
                  ? "text-destructive"
                  : "text-muted-foreground"
              }`}
            >
              {String(data.payment_status).toUpperCase()}
            </span>
          </div>
        </div>
      </div>

      {/* Delivery / Shipping Card */}
      <div className="reference-order-delivery mt-4 min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
        <div className="px-4 py-3 border-b border-border flex items-center gap-2 font-bold text-sm">
          Delivery
        </div>
        <div className="px-4 py-4 space-y-3">
          {/* Delivery method row */}
          <div className="reference-order-delivery-option flex items-start gap-3 p-3 rounded-lg bg-muted/50">
            <div className="w-10 h-10 rounded-full bg-primary-soft flex items-center justify-center shrink-0">
              {data.delivery_type === "pickup" ? (
                <Store size={18} className="text-primary" />
              ) : (
                <Truck size={18} className="text-primary" />
              )}
            </div>
            <div>
              <h3 className="text-base font-medium">Delivery Option</h3>
              <p className="text-sm">
                {data.delivery_type === "pickup" ? (data.payment_method==="pay_on_collection"?"Seller Shop Pickup":"Pickup") : "Door Delivery"}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {data.delivery_type === "pickup"
                  ? "Collect your package at the recorded collection location"
                  : "Your package will be delivered to your address"}
              </p>
            </div>
          </div>

          {/* Address details */}
          <div className="reference-order-address space-y-1 break-words text-sm"><h3 className="text-base font-medium">{data.delivery_type==="pickup"?"Collection details":"Delivery Address"}</h3>
            <p className="font-semibold text-foreground">{data.delivery_name}</p>
            <p className="text-muted-foreground">{data.delivery_phone}</p>
            {data.delivery_type === "pickup" && data.pickup_station && (
              <p className="font-semibold text-primary mt-1 flex items-center gap-1.5">
                <Store size={14} />
                {data.pickup_station}
              </p>
            )}
            <p className="text-muted-foreground mt-1">{data.delivery_type==="pickup"?"Contact address: ":""}{data.delivery_address}</p>
            <p className="text-muted-foreground">
              {data.delivery_city}, {data.delivery_region}
            </p>
            <DestinationLink lat={data.destination_latitude} lng={data.destination_longitude} pickup={data.delivery_type==="pickup"}/>
            {data.delivery_notes && (
              <p className="text-sm text-muted-foreground italic mt-2 bg-muted/40 p-2 rounded">
                Note: {data.delivery_notes}
              </p>
            )}
          </div>
          <div className="border-t border-border pt-3"><h3 className="text-base font-medium">Shipping Details</h3><p className="mt-1 text-sm">{data.delivery_type==="pickup"?"Collection at "+(data.pickup_station??"the selected pickup location"):"Door delivery"}</p>{data.estimated_delivery_date&&<p className="text-sm">Original estimated delivery: <strong>{orderDate(data.estimated_delivery_date+"T00:00:00Z")}</strong></p>}</div>
        </div>
      </div>

      {foodOrderDetails && (
        <div className="mt-4 min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
          <div className="px-4 py-3 border-b border-border flex items-center gap-2 font-bold text-sm">
            <Clock size={16} className="text-primary" /> Food Order Details
          </div>
          <div className="px-4 py-4 space-y-2 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><span className="text-muted-foreground">Preparation</span><span className="font-semibold">{foodOrderDetails.preparation_minutes} minutes</span></div>
            <div className="flex flex-wrap justify-between gap-2"><span className="text-muted-foreground">Order timing</span><span className="font-semibold text-right">{foodOrderDetails.requested_for ? new Date(foodOrderDetails.requested_for).toLocaleString("en-GH", { dateStyle: "medium", timeStyle: "short" }) : "As soon as possible"}</span></div>
            <div className="flex flex-wrap justify-between gap-2"><span className="text-muted-foreground">Food order status</span><span className="font-semibold capitalize">{String(foodOrderDetails.status).replaceAll("_", " ")}</span></div>
            <p className="text-xs text-muted-foreground">The food seller will prepare your order for the selected time and fulfil it using your chosen pickup or delivery method.</p>
          </div>
        </div>
      )}

      {/* Delivery progress */}
      <details className="reference-order-live-timeline mt-4 min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
        <summary className="cursor-pointer px-4 py-3 border-b border-border flex items-center justify-between">
          <span className="font-bold text-sm">Status Timeline</span>
          <Link
            to="/orders/status/$id"
            params={{ id: data.id }}
            className="inline-flex min-h-11 items-center gap-0.5 text-xs font-semibold text-primary"
          >
            Full History <ChevronRight size={14} />
          </Link>
        </summary>
        <div className="px-5 py-5 md:px-8">
          {cancelled ? (
            <div className="flex items-center gap-3 p-3 rounded-lg bg-destructive/5 border border-destructive/10">
              <Ban size={22} className="text-destructive shrink-0" />
              <div>
                <p className="font-bold text-sm text-destructive">Order Cancelled</p>
                <p className="text-xs text-muted-foreground mt-0.5">This order was cancelled and will not be processed.</p>
              </div>
            </div>
          ) : (
            <ol className="relative">
              {activeStatusFlow.map((s, i) => {
                const reached = i === currentIdx || historyMap.has(s);
                const isCurrent = i === currentIdx;
                const at = historyMap.get(s);
                const isLastStep = i === activeStatusFlow.length - 1;

                return (
                  <li key={s} aria-current={isCurrent ? "step" : undefined} className="relative flex min-w-0 gap-3">
                    {/* Timeline line + icon column */}
                    <div className="flex flex-col items-center shrink-0">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center border-2 transition-colors ${
                          isCurrent
                            ? "border-primary bg-primary text-primary-foreground"
                            : reached
                            ? "border-success bg-success text-success-foreground"
                            : "border-border bg-card text-muted-foreground"
                        }`}
                      >
                        {isCurrent ? (STATUS_ICONS[s] ?? <Clock size={16}/>) : reached ? (
                          <CheckCircle2 size={16} strokeWidth={2.5} />
                        ) : (
                          <Circle size={16} />
                        )}
                      </div>
                      {!isLastStep && (
                        <div
                          className={`w-0.5 flex-1 mt-1 ${
                            reached && i < currentIdx ? "bg-success" : "bg-border"
                          }`}
                          style={{ minHeight: 32 }}
                        />
                      )}
                    </div>

                    {/* Step content */}
                    <div className="min-w-0 pb-5">
                      <p
                        className={`text-sm font-bold ${
                          reached ? "text-foreground" : "text-muted-foreground"
                        }`}
                      >
                        {(foodOrderDetails ? FOOD_STATUS_NAMES[s] : undefined) ?? STATUS_NAMES[s] ?? s.replaceAll("_", " ")}
                      </p>
                      {at && (
                        <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                          <Clock size={11} />
                          {new Date(at).toLocaleDateString("en-GB", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      )}
                      {isCurrent && !cancelled && (
                        <p className="text-xs text-primary mt-1 font-medium">Current step</p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </details>

      {!isFoodOrderDetailsLoading && !foodDetailsError && groupQuery.isSuccess && !groupQuery.data?.grouped && <CancelBlock order={data} foodStatus={foodOrderDetails?.status ?? null} />}

      {/* Need help */}
      <div className="px-4 py-4 mt-2 text-center">
        <p className="text-xs text-muted-foreground">Need help with this order?</p>
        <Link
          to="/help"
          className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-primary"
        >
          Contact Support
        </Link>
      </div>
    </div>
  );
}
