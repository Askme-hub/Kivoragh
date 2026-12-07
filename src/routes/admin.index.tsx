import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownToLine, ArrowRight, Box, Clock, PackageCheck, ShoppingBag, Store, Users, RefreshCw, Wallet, Truck, Image, TicketPercent, Crown, Mail, ShieldCheck, Flag, LifeBuoy, FileText, BadgeCheck, ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
const formatGHC = (value: number) => `GH₵ ${value.toLocaleString("en-GH", {minimumFractionDigits:2,maximumFractionDigits:2})}`;

export const Route = createFileRoute("/admin/")({
  component: AdminOverview,
  head: () => ({ meta: [
    { title: "Marketplace Overview — Kivora Admin" },
    { name: "description", content: "Monitor sellers, orders, products and payouts across Kivora Ghana." },
    { property: "og:title", content: "Marketplace Overview — Kivora Admin" },
    { property: "og:description", content: "Kivora marketplace performance and operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
});

function AdminOverview() {
  const { data, isPending, isError, isFetching, refetch, dataUpdatedAt } = useQuery({
    queryKey: ["admin-overview"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const [products, sellers, orders, withdrawals, pendingP, pendingS, issues, verif, unpaid, refunds, reports, users, approved, pickupApproved, pickupPending] = await Promise.all([
        supabase.from("products").select("id", { count: "exact", head: true }),
        supabase.from("seller_profiles").select("user_id, shop_name, status, created_at", { count: "exact" }).order("created_at", { ascending: false }).limit(4),
        supabase.from("orders").select("id, total, status, payment_status, created_at, order_number", { count: "exact" }).order("created_at", { ascending: false }).limit(4),
        supabase.from("withdrawal_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
        supabase.from("products").select("id", { count: "exact", head: true }).eq("approval_status", "pending"),
        supabase.from("seller_profiles").select("user_id", { count: "exact", head: true }).eq("status", "pending"),
        supabase.from("order_issues").select("id", { count: "exact", head: true }).eq("status", "open"),
        supabase.from("seller_profiles").select("user_id", { count: "exact", head: true }).eq("verification_status" as any, "pending"),
        supabase.from("orders").select("id", { count: "exact", head: true }).in("status", ["placed", "pending_confirmation", "waiting_to_be_shipped"]),
        supabase.from("orders").select("id", {count:"exact",head:true}).eq("refund_status","pending"),
        supabase.from("chat_reports").select("id", {count:"exact",head:true}).eq("status","open"),
        supabase.from("profiles").select("id", {count:"exact",head:true}),
        supabase.from("seller_profiles").select("user_id", {count:"exact",head:true}).eq("status","approved"),
        supabase.from("pickup_stations").select("id",{count:"exact",head:true}).eq("status","approved"),
        supabase.from("pickup_stations").select("id",{count:"exact",head:true}).eq("status","pending_review"),
      ]);
      const count = (r: {count:number|null;error:unknown}) => r.error ? null : r.count;
      return {
        pickupApproved:count(pickupApproved),pickupPending:count(pickupPending),profileCount: count(users), approvedSellers: count(approved), pendingRefunds: count(refunds), openReports: count(reports),
        recentOrdersError: !!orders.error, recentSellersError: !!sellers.error,
        productCount: count(products),
        pendingProducts: count(pendingP),
        sellerCount: count(sellers),
        pendingSellers: count(pendingS),
        orderCount: count(orders),
        pendingPayouts: count(withdrawals),
        openIssues: count(issues),
        pendingVerif: count(verif),
        pendingOrders: count(unpaid),
        recentSellers: sellers.data ?? [],
        recentOrders: orders.data ?? [],
      };
    },
  });

  const metric = (n: number | null | undefined) => isPending ? "…" : isError || n == null ? "—" : n.toLocaleString("en-GH");
  const stats = [
    { label: "User profiles", value: data?.profileCount, detail: "Registered profiles", icon: Users, to: "/admin/users" as const },
    { label: "Seller accounts", value: data?.sellerCount, detail: `${metric(data?.approvedSellers)} approved`, icon: Store, to: "/admin/sellers" as const },
    { label: "Products", value: data?.productCount, detail: `${metric(data?.pendingProducts)} awaiting approval`, icon: Box, to: "/admin/products" as const },
    { label: "Total orders", value: data?.orderCount, detail: "Across the marketplace", icon: ShoppingBag, to: "/admin/orders" as const },
  ];
  const tasks = [
    { to: "/admin/withdrawals" as const, label: "Payout requests", n: data?.pendingPayouts, icon: ArrowDownToLine },
    { to: "/admin/orders" as const, label: "Refunds to process", n: data?.pendingRefunds, icon: Wallet },
    { to: "/admin/issues" as const, label: "Open order issues", n: data?.openIssues, icon: LifeBuoy },
    { to: "/admin/products" as const, label: "Products to approve", n: data?.pendingProducts, icon: Box },
    { to: "/admin/pickup-stations" as const, label: "Pickup applications", n: data?.pickupPending, icon: PackageCheck },
    { to: "/admin/sellers" as const, label: "Seller applications", n: data?.pendingSellers, icon: Store },
    { to: "/admin/sellers" as const, label: "Verification requests", n: data?.pendingVerif, icon: BadgeCheck },
    { to: "/admin/orders" as const, label: "Orders to process", n: data?.pendingOrders, icon: ShoppingBag },
    { to: "/admin/reports" as const, label: "Open chat reports", n: data?.openReports, icon: Flag },
  ];
  const actions = [
    { to: "/admin/finance" as const, label: "Finance", icon: Wallet },
    { to: "/admin/pickup-stations" as const, label: "Pickup network", icon: PackageCheck },
    { to: "/admin/delivery" as const, label: "Delivery fees", icon: Truck },
    { to: "/admin/content" as const, label: "Site content", icon: FileText },
    { to: "/admin/banners" as const, label: "Banners", icon: Image },
    { to: "/admin/coupons" as const, label: "Coupons", icon: TicketPercent },
    { to: "/admin/subscriptions" as const, label: "Plans", icon: Crown },
    { to: "/admin/messages" as const, label: "Messages", icon: Mail },
    { to: "/admin/users" as const, label: "Users & roles", icon: Users },
  ];
  const unavailable = isError || data?.approvedSellers == null || data?.pickupApproved == null || [...stats.map(s=>s.value), ...tasks.map(t=>t.n)].some(n=>n==null) || data?.recentOrdersError || data?.recentSellersError;
  return (
    <div className="dashboard-canvas mx-auto w-full min-w-0 max-w-7xl space-y-4 px-3 pb-8 pt-4 sm:px-5 lg:px-6">
      <section className="relative isolate overflow-hidden rounded-3xl bg-[#172554] p-4 text-white sm:p-6">
        <div className="pointer-events-none absolute -right-14 -top-24 -z-10 h-64 w-64 rounded-full bg-blue-400/15"/>
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1"><p className="flex items-center gap-2 text-xs font-semibold tracking-wide text-blue-200"><ShieldCheck size={16}/> MARKETPLACE CONTROL</p><h1 className="mt-2 break-words font-display text-2xl font-bold sm:text-3xl">Admin overview</h1><p className="mt-2 text-sm text-white/75">Monitor Kivora and manage the operations that need your attention.</p></div>
          <button type="button" onClick={()=>refetch()} disabled={isFetching} aria-label="Refresh dashboard" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/20 bg-white/10 disabled:opacity-50"><RefreshCw size={18} className={isFetching?"animate-spin":""}/></button>
        </div>
        <p className="mt-4 text-xs text-white/70">{isPending?"Loading dashboard…":isError?"Dashboard unavailable":dataUpdatedAt?`Last refreshed ${new Date(dataUpdatedAt).toLocaleTimeString("en-GH",{hour:"2-digit",minute:"2-digit"})}`:""}</p>
      </section>
      {!isPending && unavailable && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-sm"><span>Some dashboard data could not be loaded. Unavailable values are shown as a dash.</span><button type="button" onClick={()=>refetch()} className="min-h-11 font-semibold text-primary">Retry</button></div>}
      <section aria-label="Marketplace metrics" className="grid min-w-0 grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        {stats.map(({label,value,detail,icon:Icon,to})=><Link to={to} key={label} className="min-w-0 rounded-2xl border border-border bg-card p-3 hover:border-primary/40 sm:p-4"><span className="grid h-10 w-10 place-items-center rounded-xl bg-primary-soft text-primary"><Icon size={20}/></span><p className="mt-3 break-words font-display text-2xl font-bold tabular-nums">{metric(value)}</p><p className="mt-1 text-sm font-semibold">{label}</p><p className="mt-1 break-words text-xs text-muted-foreground">{detail}</p></Link>)}
      </section>
      <section className="rounded-2xl border border-border bg-card p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><PackageCheck size={23}/></span><div><h2 className="font-display text-lg font-bold">Pickup network</h2><p className="text-xs text-muted-foreground">Station onboarding and review</p></div></div><Link to="/admin/pickup-stations" className="flex min-h-11 items-center gap-1 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">Manage stations <ChevronRight size={16}/></Link></div><div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-xl bg-muted/70 p-3"><p className="text-xs text-muted-foreground">Approved stations</p><p className="mt-1 text-2xl font-bold tabular-nums">{metric(data?.pickupApproved)}</p></div><div className="rounded-xl bg-muted/70 p-3"><p className="text-xs text-muted-foreground">Awaiting approval</p><p className="mt-1 text-2xl font-bold tabular-nums">{metric(data?.pickupPending)}</p></div></div></section>
      <section className="min-w-0 rounded-2xl border border-border bg-card p-3 sm:p-5">
        <h2 className="font-display text-lg font-bold">Needs your attention</h2><p className="mt-1 text-xs text-muted-foreground">Review the outstanding requests and queues.</p>
        <div className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {tasks.map(({to,label,n,icon:Icon})=><Link key={label} to={to} className="flex min-h-16 min-w-0 items-center gap-2 rounded-xl border border-border p-3 hover:border-primary/40"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted text-primary"><Icon size={18}/></span><span className="min-w-0 flex-1 break-words text-sm font-semibold">{label}</span><span className={`shrink-0 rounded-lg px-2 py-1 text-sm font-bold tabular-nums ${n!=null&&n>0?"bg-primary-soft text-primary":"bg-muted text-muted-foreground"}`}>{metric(n)}</span><ChevronRight size={15} className="shrink-0 text-muted-foreground"/></Link>)}
        </div>
      </section>
      <section className="rounded-2xl border border-border bg-card p-3 sm:p-5"><h2 className="font-display text-lg font-bold">Quick actions</h2><div className="mt-3 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4 2xl:grid-cols-5">{actions.map(({to,label,icon:Icon})=><Link key={to} to={to} className="flex min-h-20 min-w-0 flex-col items-center justify-center gap-2 rounded-xl bg-muted/50 px-1 py-3 text-center hover:bg-primary-soft"><Icon size={22} className="text-primary"/><span className="break-words text-xs font-semibold">{label}</span></Link>)}</div></section>
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(260px,.8fr)]">
        <section className="min-w-0 rounded-2xl border border-border bg-card p-3 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-lg font-bold">Recent orders</h2><Link to="/admin/orders" className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-primary">View all <ArrowRight size={15}/></Link></div>
          <div className="divide-y divide-border">{(data?.recentOrders??[]).map(o=><div key={o.id} className="flex min-w-0 flex-wrap items-center gap-2 py-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted"><PackageCheck size={18}/></span><div className="min-w-0 flex-1"><p className="break-all text-sm font-semibold">Order #{o.order_number}</p><p className="text-xs text-muted-foreground">{new Date(o.created_at).toLocaleDateString("en-GH")}</p><p className="text-xs text-muted-foreground">Payment: {String(o.payment_status??"unknown").replaceAll("_"," ")}</p></div><div className="min-w-0 text-right"><p className="break-words text-sm font-bold">{formatGHC(Number(o.total))}</p><p className="max-w-[130px] break-words text-xs text-muted-foreground">{String(o.status).replaceAll("_"," ")}</p></div></div>)}</div>
          {(data?.recentOrders.length??0)===0&&<p className="py-8 text-center text-sm text-muted-foreground">{isPending?"Loading orders…":isError||data?.recentOrdersError?"Orders unavailable":"No recent orders"}</p>}
        </section>
        <section className="min-w-0 rounded-2xl border border-border bg-card p-3 sm:p-5"><h2 className="font-display text-lg font-bold">Newest shops</h2><div className="mt-3 space-y-2">{(data?.recentSellers??[]).map(s=><div key={s.user_id} className="flex min-w-0 items-center gap-3 rounded-xl bg-muted/50 p-3"><Store size={20} className="shrink-0 text-primary"/><div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{s.shop_name}</p><p className="text-xs capitalize text-muted-foreground">{s.status}</p></div>{s.status==="pending"&&<Clock size={17} className="shrink-0 text-warning-ink"/>}</div>)}</div>{(data?.recentSellers.length??0)===0&&<p className="py-6 text-center text-sm text-muted-foreground">{isPending?"Loading shops…":isError||data?.recentSellersError?"Shops unavailable":"No recent shops"}</p>}<Link to="/admin/sellers" className="mt-3 flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border text-sm font-semibold">Manage sellers <ArrowRight size={16}/></Link></section>
      </div>
    </div>
  );
}
