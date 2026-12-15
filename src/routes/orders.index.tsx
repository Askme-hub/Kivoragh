import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Package, ChevronRight, ShoppingBag, ShoppingCart, Search, X, RefreshCw } from "lucide-react";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { customerOrderStatus, orderClosed, orderDate, orderStatusLabel, orderStatusTone, recordedStatusDate } from "@/lib/order-presentation";

export const Route = createFileRoute("/orders/")({
  component: Orders,
  head: () => ({ meta: [{ title: "My Orders – Kivora Ghana" }, { name: "description", content: "View purchases, food orders and delivery updates from Kivora Ghana." }, { property: "og:title", content: "My Orders – Kivora Ghana" }, { property: "og:description", content: "Track your Kivora purchases and food orders." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

function Orders() {
  const [tab, setTab] = useState<"ongoing" | "closed">("ongoing");
  const [search, setSearch] = useState("");
  const { user, loading: authLoading } = useAuth();

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["orders", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("id, order_number, status, payment_status, payment_method, total, item_count, created_at, estimated_delivery_date, cancelled_at, refund_status, refunded_at, order_items(id, name, image_url, qty), order_status_history(status, created_at)")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      const orders = data ?? [];
      const orderIds = orders.map((order) => order.id);
      if (orderIds.length === 0) return [];
      const { data: foodRows, error: foodError } = await (supabase as any)
        .from("food_order_details")
        .select("order_id, status, created_at, accepted_at, preparing_at, ready_at, dispatched_at, completed_at")
        .in("order_id", orderIds);
      if (foodError) throw foodError;
      const foodStatusByOrder = new Map<string,{status:string;created_at?:string;accepted_at?:string;preparing_at?:string;ready_at?:string;dispatched_at?:string;completed_at?:string}>(
        (foodRows ?? []).map((row: { order_id: string; status: string }) => [row.order_id, row])
      );
      return orders.map((order) => ({
        ...order,
        display_status: ["cancelled", "pending_payment"].includes(order.status)
          ? order.status
          : (foodStatusByOrder.get(order.id)?.status ?? order.status),
        food:foodStatusByOrder.get(order.id),
      }));
    },
    refetchInterval: 5000,
    refetchOnWindowFocus: true,
  });

  const query = search.trim().toLowerCase();
  const filtered=(data??[]).filter(o=>(tab==="closed"?orderClosed(o):!orderClosed(o))&&(!query||String(o.order_number).toLowerCase().includes(query)||o.order_items?.some(i=>i.name.toLowerCase().includes(query))));
  return <main className="reference-orders mx-auto w-full min-w-0 max-w-5xl pb-8">
    <div className="reference-orders-title flex items-center justify-between bg-card px-4 py-3"><h1 className="text-2xl font-bold">Orders</h1>{user&&<button type="button" aria-label="Refresh orders" onClick={()=>void refetch()} disabled={isFetching} className="grid h-9 w-9 place-items-center text-muted-foreground"><RefreshCw size={17} className={isFetching?"animate-spin":""}/></button>}</div>
    {!authLoading&&!user?<div className="m-3 rounded bg-card p-8 text-center"><ShoppingBag size={35} className="mx-auto text-primary"/><h2 className="mt-3 text-lg font-bold">Sign in to see your orders</h2><Link to="/login" className="mt-4 inline-flex min-h-12 items-center rounded bg-primary px-5 text-sm font-bold text-primary-foreground">Log in</Link></div>:<>
      <div className="reference-orders-tabs grid grid-cols-2 bg-card" role="group" aria-label="Filter orders">{([["ongoing","ONGOING/DELIVERED"],["closed","CANCELED/RETURNED"]] as const).map(([value,label])=><button key={value} type="button" aria-pressed={tab===value} onClick={()=>setTab(value)} className={"min-h-12 border-b-[3px] px-1 text-sm font-medium "+(tab===value?"border-primary text-primary":"border-transparent text-muted-foreground")}>{label}</button>)}</div>
      <details className="reference-orders-search bg-card px-3"><summary className="cursor-pointer py-1 text-xs text-muted-foreground">Search orders</summary><div className="flex min-h-11 items-center gap-2 pb-2"><Search size={17}/><input type="search" aria-label="Search orders" placeholder="Order number or product name" value={search} onChange={e=>setSearch(e.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-none"/>{search&&<button type="button" aria-label="Clear search" onClick={()=>setSearch("")}><X size={16}/></button>}</div></details>
      {authLoading||isLoading?<div role="status" aria-label="Loading orders" className="grid gap-2 p-2 lg:grid-cols-2">{[0,1,2,3].map(i=><div key={i} className="h-28 animate-pulse rounded-lg bg-muted"/>)}</div>:isError?<div className="m-2 rounded bg-card p-6 text-center"><p>Unable to load orders.</p><button type="button" onClick={()=>void refetch()} className="mt-3 min-h-11 text-primary">Try again</button></div>:!filtered.length?<div className="m-2 rounded bg-card p-8 text-center"><Package size={36} className="mx-auto text-muted-foreground"/><h2 className="mt-3 font-bold">{query?"No matching orders":"No orders here yet"}</h2>{query?<button type="button" onClick={()=>setSearch("")} className="min-h-11 text-primary">Clear search</button>:<Link to="/categories" className="mt-3 inline-flex min-h-11 items-center gap-2 text-primary">Browse products <ChevronRight size={16}/></Link>}</div>:<div className="reference-orders-list grid gap-2 pt-2 lg:grid-cols-2">
        {filtered.flatMap(o=>{
          const status=customerOrderStatus(o,String(o.display_status));
          const food=o.food;
          const foodDates:Record<string,string|undefined>={placed:food?.created_at,accepted:food?.accepted_at,preparing:food?.preparing_at,ready_for_pickup:food?.ready_at,out_for_delivery:food?.dispatched_at,completed:food?.completed_at};
          const date=orderDate(recordedStatusDate(status,o)??foodDates[status]);
          const items=o.order_items?.length?o.order_items:[{id:o.id,name:"Order",image_url:null,qty:o.item_count}];
          return items.map(it=><Link key={o.id+":"+it.id} to="/orders/$id" params={{id:o.id}} className="reference-order-row flex min-w-0 items-start gap-2 rounded-lg bg-card p-2">
            <div className="reference-order-photo grid aspect-square w-24 shrink-0 place-items-center overflow-hidden rounded bg-product-backdrop">{it.image_url?<img src={it.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain" onError={e=>{e.currentTarget.hidden=true;}}/>:<ShoppingCart size={37} className="text-muted-foreground/50"/>}</div>
            <div className="min-w-0 flex-1"><p className="truncate text-sm">{it.name}</p><p className="break-all text-sm">Order #{o.order_number}</p>{it.qty>1&&<p className="text-xs text-muted-foreground">Qty: {it.qty}</p>}<span className={"reference-order-status "+orderStatusTone(status)}>{orderStatusLabel(status)}</span>{date?<p className="text-sm font-bold">On {date}</p>:<p className="text-xs text-muted-foreground">Placed on {orderDate(o.created_at)}</p>}{!orderClosed(o)&&o.estimated_delivery_date&&!["delivered","completed"].includes(status)&&<p className="mt-1 text-xs text-muted-foreground">Estimated delivery: {orderDate(o.estimated_delivery_date+"T00:00:00Z")}</p>}</div>
          </Link>);
        })}
      </div>}
    </>}
  </main>;
}
