import { SellerShopCollection } from "@/components/ShopCollection";
import {useAuth} from "@/hooks/use-auth";
import {Button} from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useRef } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { DestinationLink } from "@/components/DestinationLink";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Printer, Truck, CheckCircle2, Clock } from "lucide-react";
import { toast } from "sonner";
import { useState } from "react";
import { getSellerOrder, updateItemFulfillment, updateFoodOrderStatus } from "@/lib/seller-orders.functions";
import { formatGHC } from "@/lib/store";

export const Route = createFileRoute("/seller/orders/$id")({ component: SellerOrderDetail });

const STEPS = [
  { key: "processing", label: "Processing", icon: Clock },
  { key: "shipped", label: "Shipped", icon: Truck },
  { key: "delivered", label: "Delivered", icon: CheckCircle2 },
] as const;

const STATUS_RANK: Record<string, number> = {
  pending: 0,
  processing: 0,
  shipped: 1,
  delivered: 2,
};

function SellerOrderDetail() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const {user}=useAuth();
  const [statusBusy,setStatusBusy]=useState(false);const statusLock=useRef(false);
  const fetchOrder = useServerFn(getSellerOrder);
  const updateFn = useServerFn(updateItemFulfillment);
  const updateFoodFn = useServerFn(updateFoodOrderStatus);
  const [foodBusy, setFoodBusy] = useState(false);
  const [parcelBusy,setParcelBusy]=useState(false);
  const parcelLock=useRef(false);

  const [rider, setRider] = useState({ name: "", phone: "", note: "" });
  const { data: order, isLoading, isError, refetch } = useQuery({
    queryKey: ["seller-order",user?.id,id],
    enabled:!!user,
    queryFn: () => fetchOrder({ data: { orderId: id } }),
  });

  if (isLoading||!user) return <div className="space-y-3 p-4" aria-label="Loading order">{[1,2,3].map(n=><div key={n} className="h-32 animate-pulse rounded-xl bg-muted"/>)}</div>;
  if(isError)return <p className="p-6 text-sm">Unable to verify order details. <button onClick={()=>refetch()}>Retry</button></p>;
  if (!order) return <p className="p-6 text-sm">Order not found.</p>;

  const setStatus = async (status: "processing" | "shipped" | "delivered") => {
    if(statusLock.current||!confirm("Confirm this fulfillment update? It cannot be reversed here."))return;
    statusLock.current=true;setStatusBusy(true);
    try {
      await updateFn({
        data: {
          itemIds: order.items.map((i) => i.id),
          status,
          ...(status === "shipped"
            ? { rider_name: rider.name, rider_phone: rider.phone, tracking_note: rider.note }
            : {}),
        },
      });
      toast.success(`Items marked as ${status}`);
      qc.invalidateQueries({ queryKey: ["seller-order",user?.id,id] });
      qc.invalidateQueries({ queryKey: ["seller-orders"] });
    } catch (e: any) {
      toast.error(e.message ?? "Update failed");
    }finally{statusLock.current=false;setStatusBusy(false);}
  };

  const currentStatus = order.items[0]?.fulfillment_status ?? "processing";
  const canPrint=!order.pickup_verification_unavailable&&order.status!=="cancelled"&&(order.payment_method==="cod"||order.payment_status==="paid")&&(!order.partner_pickup||(order.payment_status==="paid"&&!!order.partner_pickup.barcode));
  const foodCollection=order.payment_method==="pay_on_collection"&&order.food_order?.fulfillment_method==="pickup";
  const paymentBlocked=order.payment_method==="pay_on_collection"||(order.payment_method!=="cod"&&order.payment_status!=="paid");

  return (
    <div className="dashboard-canvas mx-auto w-full min-w-0 max-w-5xl space-y-4 px-3 py-4 sm:px-5 lg:px-6 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link to="/seller/orders" className="flex items-center gap-1 text-sm text-muted-foreground">
          <ArrowLeft size={18} /> Back to orders
        </Link>
        {canPrint?<Link
          to="/seller/orders/$id/slip"
          params={{ id }}
          className="flex min-h-11 items-center gap-1 rounded-lg bg-primary text-primary-foreground px-3 py-1.5 text-sm font-bold"
        >
          <Printer size={16} /> Parcel slip
        </Link>:<span className="text-xs text-muted-foreground">Parcel slip unavailable</span>}
      </div>

      <div className="bg-card border border-border rounded-xl p-4">
        <div className="flex justify-between items-start">
          <div>
            <h1 className="text-lg font-bold">Order #{order.order_number}</h1>
            <p className="text-xs text-muted-foreground">{new Date(order.created_at).toLocaleString()}</p>
          </div>
          <span
            className={`text-xs font-bold px-2 py-1 rounded ${
              order.payment_status === "paid"
                ? "bg-success-soft text-success-ink"
                : "bg-secondary"
            }`}
          >
            {String(order.payment_status).toUpperCase()}
          </span>
        </div>
      </div>

      {paymentBlocked&&!foodCollection&&<div role="status" className="rounded-xl border border-border bg-card p-4 text-sm">Payment has not been verified. Do not dispatch this order yet.</div>}
      {order.food_order && (
        <div className="bg-card border border-primary/20 rounded-xl p-4">
          <h2 className="font-bold text-sm mb-3">Food order instructions</h2>
          <dl className="space-y-2 text-sm">
            <Row label="Method" value={order.food_order.fulfillment_method === "pickup" ? "Customer pickup" : "Door delivery"} />
            <Row label="Timing" value={order.food_order.requested_for ? new Date(order.food_order.requested_for).toLocaleString("en-GH", { dateStyle: "medium", timeStyle: "short" }) : "Prepare as soon as possible"} />
            <Row label="Prep time" value={`${order.food_order.preparation_minutes} minutes`} />
            <Row label="Food status" value={order.food_order.status.replaceAll("_", " ")} />
          </dl>
          <div className="mt-4 border-t border-border pt-3">
            {(() => {
              const status = order.food_order.status;
              const next = status === "placed" ? "accepted"
                : status === "accepted" ? "preparing"
                : status === "preparing"
                  ? (order.food_order.fulfillment_method === "pickup" ? "ready_for_pickup" : "out_for_delivery")
                  : (status === "ready_for_pickup" || status === "out_for_delivery") ? "completed" : null;
              const labels: Record<string, string> = {
                accepted: "Accept food order",
                preparing: "Start preparing",
                ready_for_pickup: "Mark ready for pickup",
                out_for_delivery: "Mark out for delivery",
                completed: "Mark completed",
              };
              return foodCollection&&status==="ready_for_pickup" ? <p className="rounded-lg bg-muted p-3 text-sm">Ready for collection. Verify payment and use the customer’s code below.</p> : next ? (
                <button
                  type="button"
                  disabled={foodBusy || (paymentBlocked&&!foodCollection) || (foodCollection&&next==="completed") || order.status === "cancelled"}
                  onClick={async () => {
                    setFoodBusy(true);
                    try {
                      await updateFoodFn({ data: { orderId: order.id, status: next as "accepted" | "preparing" | "ready_for_pickup" | "out_for_delivery" | "completed" } });
                      toast.success("Food order updated");
                      qc.invalidateQueries({ queryKey: ["seller-order",user?.id,id] });
                      qc.invalidateQueries({ queryKey: ["seller-orders"] });
                    } catch (e: any) {
                      toast.error(e.message ?? "Could not update food order");
                    } finally {
                      setFoodBusy(false);
                    }
                  }}
                  className="w-full rounded-lg bg-primary px-4 py-3 text-sm font-bold text-primary-foreground disabled:opacity-50"
                >
                  {foodBusy ? "Updating…" : labels[next]}
                </button>
              ) : (
                <p className="rounded-lg bg-success/10 px-3 py-2 text-sm font-semibold text-success-ink">
                  {status === "completed" ? "Food order completed" : "This food order is no longer active"}
                </p>
              );
            })()}
            <p className="mt-2 text-[11px] text-muted-foreground">
              Update each step as you accept, prepare and fulfil the customer’s order.
            </p>
          </div>
        </div>
      )}

      <div className="bg-card border border-border rounded-xl p-4">
        <h2 className="font-bold text-sm mb-2">Customer & Delivery</h2>{order.estimated_delivery_date&&<p className="mb-3 text-base font-semibold">Original estimated delivery: {new Intl.DateTimeFormat("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"Africa/Accra"}).format(new Date(order.estimated_delivery_date+"T00:00:00Z"))}</p>}
        <dl className="text-sm space-y-1">
          <Row label="Name" value={order.customer_name} />
          <Row label="Phone" value={order.delivery_phone} />
          <Row label="Email" value={order.customer_email} />
          <Row
            label="Method"
            value={
              order.delivery_type === "pickup"
                ? `Pickup — ${order.pickup_station ?? ""}`
                : "Door delivery"
            }
          />
          <Row
            label="Address"
            value={[order.delivery_address, order.delivery_city, order.delivery_region]
              .filter(Boolean)
              .join(", ")}
          />
          {order.delivery_notes && <Row label="Notes" value={order.delivery_notes} />}
        </dl>
        <DestinationLink lat={order.destination_latitude} lng={order.destination_longitude} pickup={order.delivery_type==="pickup"}/>
      </div>

      <div className="bg-card border border-border rounded-xl p-4">
        <h2 className="font-bold text-sm mb-3">Your Items</h2>
        <div className="space-y-3">
          {order.items.map((i) => (
            <div key={i.id} className="flex gap-3 items-center">
              <div className="w-12 h-12 bg-muted rounded shrink-0">
                {i.image_url && (
                  <img src={i.image_url} alt="" className="w-full h-full object-contain" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold truncate">{i.name}</p>
                <p className="text-xs text-muted-foreground">
                  Qty {i.qty} · {i.fulfillment_status}
                </p>
              </div>
              <p className="font-bold text-sm">{formatGHC(i.price * i.qty)}</p>
            </div>
          ))}
        </div>
        <div className="flex justify-between border-t border-border mt-3 pt-3 font-bold">
          <span>Subtotal (your items)</span>
          <span>{formatGHC(order.subtotal)}</span>
        </div>
      </div>

      {order.pickup_verification_unavailable&&<div role="alert" className="rounded-xl border border-border bg-card p-4 space-y-2"><h2 className="font-bold">Pickup verification temporarily unavailable</h2><p className="text-sm">Your order is available to view. Parcel printing and fulfillment updates are blocked until pickup assignment can be verified.</p><button type="button" className="font-semibold text-primary" onClick={()=>refetch()}>Retry verification</button></div>}
      {order.partner_pickup&&<div className="bg-card border border-border rounded-xl p-4 space-y-3"><h2 className="font-bold">Pickup parcel fulfillment</h2><p className="text-sm">{order.partner_pickup.station_name} · {order.partner_pickup.station_code}</p><p className="text-xs">Parcel status: {order.partner_pickup.status??"Awaiting preparation"}</p><p className="text-xs">Pack securely and attach the parcel slip outside. Station staff must never open the parcel.</p>{order.partner_pickup.status==="prepared"&&<button type="button" className="rounded-lg bg-primary px-4 py-3 text-sm font-bold text-primary-foreground disabled:opacity-50" disabled={parcelBusy||!order.partner_pickup.enabled||order.payment_status!=="paid"||order.status==="cancelled"} onClick={async()=>{if(parcelLock.current||!confirm("Confirm the parcel is sealed, labeled and physically dispatched?"))return;parcelLock.current=true;setParcelBusy(true);try{const {data,error}=await(supabase as any).rpc("pickup_dispatch_parcel",{_parcel_id:order.partner_pickup!.parcel_id});if(error)throw error;if(data!=="dispatched"&&data!=="received")throw Error("Dispatch status not confirmed");toast.success("Parcel dispatched");await refetch();await qc.invalidateQueries({queryKey:["pickup-parcel-desk"]});}catch(e:any){toast.error(e?.message??"Unable to confirm dispatch. Refresh before retrying.");}finally{parcelLock.current=false;setParcelBusy(false);}}}>{parcelBusy?"Recording…":"Confirm sealed parcel dispatch"}</button>}{!order.partner_pickup.enabled&&<p className="text-xs">Parcel operations are not enabled yet.</p>}</div>}
      {!order.partner_pickup && !order.pickup_verification_unavailable && (
      <>
      {order.payment_method==="pay_on_collection"&&order.payment_status==="pending"&&["placed","processing"].includes(order.status)&&order.sole_seller&&(!order.food_order||order.food_order.status==="ready_for_pickup")&&<SellerShopCollection key={order.id} orderId={order.id} total={order.order_total} onComplete={()=>{void refetch();void qc.invalidateQueries({queryKey:["seller-orders"]});}}/>}
      {/* Ordinary marketplace fulfillment — food orders use the food-specific workflow above */}
      {!order.food_order&&order.payment_method!=="pay_on_collection"&&<div className="bg-card border border-border rounded-xl p-4 print:hidden">
        <h2 className="font-bold text-sm mb-1">Fulfillment status</h2>
        <p className="mb-3 text-[11px] text-muted-foreground">
          Status only moves forward. Once marked shipped or delivered, it cannot be undone —
          contact admin for corrections.
        </p>
        {order.status === "cancelled" ? (
          <div className="rounded-lg bg-destructive/10 text-destructive p-3 text-sm">
            <p className="font-bold">This order was cancelled — do not ship it.</p>
            <p className="text-xs mt-1">
              It's locked. If it was cancelled by mistake, contact Kivora admin to restore it.
            </p>
          </div>
        ) : (
          <>
            {STATUS_RANK[currentStatus] === 0 && (
              <div className="mb-3 grid gap-2 sm:grid-cols-2">
                <p className="sm:col-span-2 text-xs text-muted-foreground">
                  Dispatch details (shared with the customer when you mark as shipped)
                </p>
                <input
                  value={rider.name}
                  onChange={(e) => setRider({ ...rider, name: e.target.value })}
                  placeholder="Rider / courier name"
                  className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
                />
                <input
                  value={rider.phone}
                  onChange={(e) => setRider({ ...rider, phone: e.target.value })}
                  placeholder="Rider phone e.g. 024…"
                  inputMode="tel"
                  className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
                />
                <input
                  value={rider.note}
                  onChange={(e) => setRider({ ...rider, note: e.target.value })}
                  placeholder="Tracking note (e.g. VIP waybill no.)"
                  className="sm:col-span-2 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                />
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              {STEPS.map(({ key, label, icon: Icon }) => {
                const stepRank = STATUS_RANK[key] ?? 0;
                const curRank = STATUS_RANK[currentStatus] ?? 0;
                const isDone = stepRank < curRank || (stepRank === curRank && key === currentStatus);
                const isCurrent = key === currentStatus || (curRank === 0 && key === "processing");
                const isNext = stepRank === curRank + 1;
                const locked = stepRank <= curRank;
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={locked || !isNext || statusBusy || paymentBlocked || order.status === "cancelled"}
                    onClick={() => {
                      if (!isNext) return;
                      setStatus(key as "processing" | "shipped" | "delivered");
                    }}
                    className={`flex flex-col items-center gap-1 py-3 rounded-lg border text-xs font-semibold transition-colors ${
                      isCurrent
                        ? "border-primary bg-primary text-primary-foreground"
                        : isDone
                          ? "border-success/40 bg-success/10 text-success-ink opacity-90"
                          : isNext
                            ? "border-border text-foreground hover:border-primary hover:bg-primary/5"
                            : "border-border text-muted-foreground opacity-50 cursor-not-allowed"
                    } disabled:cursor-not-allowed disabled:opacity-60`}
                  >
                    <Icon size={18} />
                    {isDone && !isCurrent ? `✓ ${label}` : isNext ? `Mark ${label}` : label}
                  </button>
                );
              })}
            </div>
            {currentStatus === "delivered" && (
              <p className="mt-3 text-center text-xs text-muted-foreground">
                Delivered — locked. Contact admin if this needs changing.
              </p>
            )}
            {currentStatus === "shipped" && order.payment_method!=="pay_on_collection" && (
              <p className="mt-3 text-center text-xs text-muted-foreground">
                Shipped — you can still mark delivered. Shipping cannot be undone.
              </p>
            )}
          </>
        )}
      </div>}
      </>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex gap-2">
      <dt className="text-muted-foreground w-20 shrink-0">{label}</dt>
      <dd className="min-w-0 break-words font-medium">{value || "—"}</dd>
    </div>
  );
}
