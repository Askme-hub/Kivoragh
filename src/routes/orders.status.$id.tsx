import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, Clock, ChevronLeft } from "lucide-react";
import { customerOrderStatus, orderDate, orderStatusLabel, orderStatusTone } from "@/lib/order-presentation";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/orders/status/$id")({
  component: ItemStatus,
  head: () => ({ meta: [{ title: "Order Status History – Kivora Ghana" }] }),
});

const descriptions:Record<string,string>={pending_payment:"Payment is pending. Complete payment only if the order is still awaiting payment.",placed:"Your order has been received.",pending_confirmation:"Your order details are being checked.",waiting_to_be_shipped:"Your package is being prepared for shipment.",shipped:"Your package is on its way.",available_for_pickup:"Your order is ready for collection at the recorded location.",delivered:"Your item/order has been delivered.",cancelled:"This order was cancelled.",cancelled_payment_failed:"This order was cancelled and payment was unsuccessful.",refunded:"A refund has been recorded for this order. Check your payment account or contact support if you need help.",returned:"The order has been marked returned.",accepted:"The seller accepted your food order.",preparing:"Your food order is being prepared.",ready_for_pickup:"Your food is ready for pickup.",out_for_delivery:"Your order is on its way.",completed:"Your food order has been completed."};
function ItemStatus() {
  const { id } = Route.useParams();
  const {user,loading:authLoading}=useAuth();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["order-history", id, user?.id],
    enabled:!!user?.id,
    queryFn: async () => {
      const {data:auth,error:authError}=await supabase.auth.getUser();
      if(authError||!auth.user||auth.user.id!==user?.id)throw Error("Sign in to view this order.");
      const {data:order,error:orderError}=await supabase.from("orders").select("id,status,payment_status,refund_status,refunded_at,cancelled_at").eq("id",id).eq("user_id",auth.user.id).single();
      if(orderError||!order)throw Error("Order unavailable.");
      const {data,error}=await supabase.from("order_status_history").select("status,created_at").eq("order_id",id).order("created_at",{ascending:true});
      if(error)throw error;
      const history=(data??[]).map(h=>({...h,status:h.status==="cancelled"&&order.payment_status==="failed"?"cancelled_payment_failed":h.status}));
      const append=(status:string,created_at:string|null)=>{if(created_at&&!history.some(h=>h.status===status))history.push({status,created_at});};
      if(order.status==="cancelled")append(customerOrderStatus({...order,refund_status:null}),order.cancelled_at);
      if(order.refund_status==="refunded")append("refunded",order.refunded_at);
      const {data:food,error:foodError}=await (supabase as any).from("food_order_details").select("status,created_at,accepted_at,preparing_at,ready_at,dispatched_at,completed_at").eq("order_id",id).maybeSingle();
      if(foodError)throw foodError;
      if(food){for(const [status,at] of Object.entries({placed:food.created_at,accepted:food.accepted_at,preparing:food.preparing_at,ready_for_pickup:food.ready_at,out_for_delivery:food.dispatched_at,completed:food.completed_at})){if(typeof at==="string")append(status,at);}}
      const display=["cancelled","pending_payment","returned","refunded"].includes(order.status)?order.status:(food?.status??order.status);
      return {history:history.sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at)),current:customerOrderStatus(order,display)};
    },
    refetchInterval: 15000,
  });

  if (!authLoading&&!user) return <main className="p-6 text-center"><PageHeader title="Item Status"/><p>Sign in to view your order history.</p><Link to="/login" className="mt-3 inline-flex min-h-11 items-center text-primary">Log in</Link></main>;
  if (isLoading||authLoading) {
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

  const history=data?.history??[];
  const current=data?.current;
  const last=history[history.length-1];
  return <main className="reference-item-status mx-auto w-full min-w-0 max-w-3xl pb-8">
    <div className="reference-orders-title flex items-center gap-3 bg-card px-4 py-3"><Link to="/orders/$id" params={{id}} aria-label="Back to order details" className="hidden min-h-11 items-center md:flex"><ChevronLeft size={22}/></Link><h1 className="text-2xl font-bold">Item Status</h1></div>
    <section aria-label="Order status timeline" className="reference-status-panel mt-2 bg-card px-7 py-5">
      {!history.length?<div className="py-8 text-center"><Clock size={36} className="mx-auto text-muted-foreground"/><p className="mt-2 text-sm text-muted-foreground">No dated status updates yet.</p></div>:<ol aria-label="Chronological order status updates" className="reference-status-timeline">
        {history.map((h,i)=>{
          const isLast=i===history.length-1;
          const currentStep=isLast&&current===h.status;
          const tone=currentStep?orderStatusTone(h.status):"past";
          return <li key={h.status+":"+h.created_at+":"+i} className={"reference-status-step "+tone} aria-current={currentStep?"step":undefined}>
            <div className="reference-status-marker" aria-hidden="true">{currentStep?<span/>:<Check size={17} strokeWidth={2.8}/>}</div>
            <div className="min-w-0"><span className={"reference-order-status "+tone}>{orderStatusLabel(h.status)}</span><time dateTime={h.created_at} className="mt-1 block text-sm">{orderDate(h.created_at)??"Date unavailable"}</time>{currentStep&&<p className="mt-2 text-sm leading-snug text-muted-foreground">{descriptions[h.status]??"Status updated."}</p>}</div>
          </li>;
        })}
      </ol>}
      {current&&last?.status!==current&&<div className="mt-3 border-t border-border pt-3"><p className="text-xs text-muted-foreground">Current order status · date not recorded in history</p><span className={"reference-order-status "+orderStatusTone(current)}>{orderStatusLabel(current)}</span></div>}
    </section>
    <Link to="/orders/$id" params={{id}} className="mx-4 mt-3 inline-flex min-h-11 items-center text-sm font-medium text-primary">Back to Order Details</Link>
  </main>;
}
