import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Package, ChevronRight, ShoppingBag, Search, X, ArrowLeft, RefreshCw } from "lucide-react";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
const formatGHC = (amount: number) => `GH₵ ${Number(amount).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const Route = createFileRoute("/orders/")({
  component: Orders,
  head: () => ({ meta: [{ title: "My Orders – Kivora Ghana" }, { name: "description", content: "View purchases, food orders and delivery updates from Kivora Ghana." }, { property: "og:title", content: "My Orders – Kivora Ghana" }, { property: "og:description", content: "Track your Kivora purchases and food orders." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

const statusLabel: Record<string, { text: string; tone: string }> = {
  pending_payment: { text: "AWAITING PAYMENT", tone: "bg-warning-soft text-warning-ink" },
  placed: { text: "ORDER PLACED", tone: "bg-primary-soft text-primary" },
  pending_confirmation: { text: "PENDING", tone: "bg-warning-soft text-warning-ink" },
  waiting_to_be_shipped: { text: "PROCESSING", tone: "bg-info-soft text-info-ink" },
  shipped: { text: "SHIPPED", tone: "bg-info-soft text-info-ink" },
  available_for_pickup: { text: "READY FOR PICKUP", tone: "bg-info-soft text-info-ink" },
  delivered: { text: "DELIVERED", tone: "bg-success-soft text-success-ink" },
  accepted: { text: "ACCEPTED", tone: "bg-info-soft text-info-ink" },
  preparing: { text: "PREPARING", tone: "bg-info-soft text-info-ink" },
  ready_for_pickup: { text: "READY FOR PICKUP", tone: "bg-info-soft text-info-ink" },
  out_for_delivery: { text: "OUT FOR DELIVERY", tone: "bg-info-soft text-info-ink" },
  completed: { text: "COMPLETED", tone: "bg-success-soft text-success-ink" },
  cancelled: { text: "CANCELLED", tone: "bg-danger-soft text-danger-ink" },
};

function Orders() {
  const [tab, setTab] = useState<"all" | "ongoing" | "completed" | "cancelled">("all");
  const [search, setSearch] = useState("");
  const { user, loading: authLoading } = useAuth();

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["orders", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("id, order_number, status, payment_status, payment_method, total, item_count, created_at, estimated_delivery_date, order_items(name, image_url)")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      const orders = data ?? [];
      const orderIds = orders.map((order) => order.id);
      if (orderIds.length === 0) return [];
      const { data: foodRows, error: foodError } = await (supabase as any)
        .from("food_order_details")
        .select("order_id, status")
        .in("order_id", orderIds);
      if (foodError) throw foodError;
      const foodStatusByOrder = new Map(
        (foodRows ?? []).map((row: { order_id: string; status: string }) => [row.order_id, row.status])
      );
      return orders.map((order) => ({
        ...order,
        display_status: ["cancelled", "pending_payment"].includes(order.status)
          ? order.status
          : (foodStatusByOrder.get(order.id) ?? order.status),
      }));
    },
    refetchInterval: 5000,
    refetchOnWindowFocus: true,
  });

  const done = (o: NonNullable<typeof data>[number]) => ["delivered", "completed"].includes(String(o.display_status));
  const query = search.trim().toLowerCase();
  const filtered = (data ?? []).filter(o => {
    const matches = tab === "all" || (tab === "cancelled" ? o.status === "cancelled" : tab === "completed" ? o.status !== "cancelled" && done(o) : o.status !== "cancelled" && !done(o));
    return matches && (!query || String(o.order_number).toLowerCase().includes(query) || o.order_items?.some(i => i.name.toLowerCase().includes(query)));
  });

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl px-3 pb-8 pt-4 sm:px-6 sm:pt-6">
      <div className="mb-4 flex min-w-0 items-center gap-3">
        <Link to="/account" aria-label="Back to account" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-card"><ArrowLeft size={20}/></Link>
        <div className="min-w-0 flex-1"><h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">My orders</h1><p className="text-xs text-muted-foreground">Track purchases and food orders</p></div>
        {user && <button type="button" aria-label="Refresh orders" onClick={() => refetch()} disabled={isFetching} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-card"><RefreshCw size={17} className={isFetching ? "animate-spin" : ""}/></button>}
      </div>
      {!authLoading && !user ? (
        <div className="rounded-3xl border border-border bg-card p-8 text-center"><ShoppingBag size={35} className="mx-auto text-primary"/><h2 className="mt-3 text-lg font-bold">Sign in to see your orders</h2><Link to="/login" className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground">Log in</Link></div>
      ) : <>
        <div className="mb-4 space-y-3 rounded-2xl border border-border bg-card p-3">
          <div className="flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-border bg-background px-3"><Search size={18} className="shrink-0 text-muted-foreground"/><input type="search" aria-label="Search orders" placeholder="Order number or product name" value={search} onChange={e=>setSearch(e.target.value)} className="w-full min-w-0 flex-1 bg-transparent py-3 text-base outline-none placeholder:text-xs"/>{search && <button type="button" aria-label="Clear search" onClick={()=>setSearch("")} className="grid h-11 w-11 shrink-0 place-items-center"><X size={16}/></button>}</div>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-4" role="group" aria-label="Filter orders">{(["all","ongoing","completed","cancelled"] as const).map(t=><button type="button" key={t} onClick={()=>setTab(t)} aria-pressed={tab===t} className={`min-h-11 rounded-xl px-2 text-xs font-semibold capitalize ${tab===t?"bg-primary-soft text-foreground ring-1 ring-primary/40":"text-muted-foreground hover:bg-muted"}`}>{t}</button>)}</div>
        </div>
        {authLoading || isLoading ? <div role="status" aria-label="Loading orders" className="grid gap-3 lg:grid-cols-2">{[0,1,2,3].map(i=><div key={i} className="h-40 animate-pulse rounded-2xl bg-muted"/>)}</div> : isError ? <div className="rounded-2xl border border-border bg-card p-6 text-center"><p className="font-semibold">Unable to load orders.</p><button type="button" onClick={()=>refetch()} className="mt-3 min-h-11 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">Try again</button></div> : filtered.length===0 ? <div className="rounded-3xl border border-border bg-card px-4 py-12 text-center"><Package size={40} className="mx-auto text-primary"/><h2 className="mt-3 text-lg font-bold">{query?"No matching orders":"No orders here yet"}</h2><p className="mt-2 text-sm text-muted-foreground">{query?"Try another order number or product name.":"Your purchases will appear here."}</p>{query || tab!=="all"?<button type="button" onClick={()=>{setSearch("");setTab("all")}} className="mt-4 min-h-11 rounded-xl border border-border px-4 text-sm font-semibold">Show all orders</button>:<Link to="/categories" className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">Browse products <ChevronRight size={16}/></Link>}</div> : <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        {filtered.map(o=>{
          const first=o.order_items?.[0];
          const lab=statusLabel[String(o.display_status)] ?? {text:String(o.display_status).replaceAll("_"," "),tone:"bg-muted text-muted-foreground"};
          return <Link key={o.id} to="/orders/$id" params={{id:String(o.id)}} className="block min-w-0 overflow-hidden rounded-2xl border border-border bg-card transition hover:border-primary/40">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-3"><span className="break-all text-xs font-semibold">Order #{o.order_number}</span><span className={`rounded-md px-2 py-1 text-[10px] font-bold ${lab.tone}`}>{lab.text}</span></div>
            <div className="flex min-w-0 items-start gap-3 p-3"><div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-product-backdrop">{first?.image_url?<img src={first.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain"/>:<Package size={25} className="text-muted-foreground"/>}</div><div className="min-w-0 flex-1"><p className="line-clamp-2 break-words text-sm font-semibold">{first?.name??"Order"}</p><p className="mt-1 text-xs text-muted-foreground">{o.item_count} item{o.item_count===1?"":"s"} · {new Date(o.created_at).toLocaleDateString("en-GH",{day:"numeric",month:"short",year:"numeric"})}</p>{o.estimated_delivery_date&&!["cancelled","delivered","completed"].includes(o.status)&&<p className="mt-1 text-sm font-medium text-foreground">Estimated delivery: {new Intl.DateTimeFormat("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"Africa/Accra"}).format(new Date(o.estimated_delivery_date+"T00:00:00Z"))}</p>}<p className="mt-1 text-xs text-muted-foreground">Payment: <span className={o.payment_status==="paid"?"font-semibold text-success-ink":"font-semibold"}>{String(o.payment_status??"unknown").replaceAll("_"," ")}</span></p></div></div>
            <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2"><span className="text-base font-bold">{formatGHC(Number(o.total))}</span><span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">View details <ChevronRight size={16}/></span></div>
          </Link>;
        })}
        </div>}
      </>}
    </div>
  );
}
