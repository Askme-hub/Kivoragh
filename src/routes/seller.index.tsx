import { usePortal } from "@/components/PortalLanding";
import { Sparkles, ShieldCheck, Truck, Calculator, BellRing, BadgeCheck, PackageCheck, Handshake, Loader2 } from "lucide-react";
import { PushToggle } from "@/components/PushToggle";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Package, Clock, CheckCircle2, Store, MessageCircle, ShoppingBag, Wallet, Plus, AlertTriangle, ChevronRight, Share2, ExternalLink, TrendingUp, Star, Settings, BarChart3, ArrowUpRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useIsSeller, useSellerProfile } from "@/hooks/use-seller";
import { SellerVerification } from "@/components/SellerVerification";
const formatGHC = (value: number) => `GH₵ ${Number(value).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
import { getSellerOrders } from "@/lib/seller-orders.functions";
import { getSellerAnalytics } from "@/lib/analytics.functions";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/seller/")({
  component: SellerDashboard,
  head: () => ({ meta: [
    { title: "Seller Overview — Kivora Ghana" },
    { name: "description", content: "Track your Kivora shop performance, orders, inventory and wallet." },
    { property: "og:title", content: "Seller Overview — Kivora Ghana" },
    { property: "og:description", content: "Your Kivora seller business overview." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
});

function SellerDashboard() {
  const portal=usePortal();
  const { user } = useAuth();
  const { data: isSeller, isLoading: roleLoading } = useIsSeller(user);
  const { data: profile, isLoading: profileLoading, refetch } = useSellerProfile(user);

  if (!user) return <div className="p-6 text-sm">Please log in.</div>;
  if (roleLoading || profileLoading) return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;

  if (!isSeller && !profile) return <ApplyForm onApplied={() => refetch()} userId={user.id} />;

  if (!isSeller && profile?.status === "pending") {
    return (
      <div className="p-6 max-w-md mx-auto text-center">
        <Clock size={48} className="mx-auto text-warning-ink" />
        <h2 className="mt-4 text-xl font-bold">Application Pending</h2>
        <p className="text-muted-foreground mt-2 text-sm">
          Your seller application for <strong>{profile.shop_name}</strong> is under review.
          You'll be able to upload products once an admin approves you.
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          {portal?<Button asChild><Link to="/portal">Portal home</Link></Button>:<><Button asChild><Link to="/"><ShoppingBag /> Continue shopping</Link></Button><Button asChild variant="outline"><Link to="/categories">Browse categories</Link></Button></>}
        </div>
      </div>
    );
  }

  if (!isSeller && profile?.status === "suspended") {
    return (
      <div className="p-6 max-w-md mx-auto text-center">
        <h2 className="text-xl font-bold text-destructive">Account Suspended</h2>
        <p className="text-muted-foreground mt-2 text-sm">Contact support to restore your seller access.</p>
      </div>
    );
  }

  return (
    <div>
      {profile && (
        <div className="p-4 pb-0">
          <SellerVerification
            userId={user.id}
            status={profile.status}
            verificationStatus={(profile as any).verification_status ?? "not_verified"}
            onChanged={() => refetch()}
          />
        </div>
      )}
      <Overview userId={user.id} shopName={profile?.shop_name ?? "Your shop"} slug={(profile as any)?.slug ?? null} />
    </div>
  );
}

function Overview({ userId, shopName, slug }: { userId: string; shopName: string; slug: string | null }) {
  const [salesRange, setSalesRange] = useState<7 | 30>(7);
  const fetchOrders = useServerFn(getSellerOrders);
  const { data: products, isPending: productsLoading, isError: productsError } = useQuery({
    queryKey: ["seller-products-summary", userId],
    queryFn: async () => {
      const { data, error } = await supabase.from("products").select("id, name, price, approval_status, stock").eq("seller_id", userId);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: wallet, isPending: walletLoading, isError: walletError } = useQuery({
    queryKey: ["seller-dashboard-wallet", userId],
    queryFn: async () => {
      const { data, error } = await supabase.from("seller_wallets").select("balance, pending, total_earned").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const { data: orders = [], isPending: ordersLoading, isError: ordersError } = useQuery({ queryKey: ["seller-dashboard-orders", userId], queryFn: () => fetchOrders() });
  const fetchAnalytics = useServerFn(getSellerAnalytics);
  const { data: analytics, isPending: analyticsLoading, isError: analyticsError } = useQuery({ queryKey: ["seller-analytics", userId], queryFn: () => fetchAnalytics() });

  const pickup=useQuery({queryKey:["seller-pickup-dashboard",userId],queryFn:async()=>{
    const results=await Promise.all(["active","requested"].map(status=>supabase.from("seller_pickup_partnerships").select("id",{count:"exact",head:true}).eq("seller_id",userId).eq("status",status)));
    return {active:results[0].error?null:results[0].count,pending:results[1].error?null:results[1].count};
  },refetchInterval:30000});
  const pickupCount=(key:"active"|"pending")=>pickup.isPending?"…":pickup.isError||pickup.data?.[key]==null?"—":String(pickup.data[key]);
  const approved = products?.filter((p) => p.approval_status === "approved").length ?? 0;
  const pendingProducts = products?.filter((p) => p.approval_status === "pending").length ?? 0;
  const lowStock = products?.filter((p) => p.approval_status === "approved" && (p.stock ?? 0) <= 3) ?? [];
  const toPack = orders.filter(o => o.status !== "cancelled" && (o.payment_status === "paid" || o.payment_method === "cod") && (o.food_order ? ["placed","accepted","preparing"].includes(o.food_order.status) : o.items.some(i => !["shipped","delivered","cancelled"].includes(i.fulfillment_status)))).length;
  const onTheWay = orders.filter(o => o.status !== "cancelled" && (o.food_order ? ["out_for_delivery","ready_for_pickup"].includes(o.food_order.status) : o.items.some(i => i.fulfillment_status === "shipped"))).length;
  const delivered = orders.filter(o => o.status !== "cancelled" && (o.food_order ? o.food_order.status === "completed" : o.items.length > 0 && o.items.every(i => i.fulfillment_status === "delivered"))).length;
  const recentOrders = orders.slice(0, 6);
  const salesPoints = (analytics?.daily ?? []).slice(-salesRange);
  const salesMax = Math.max(1, ...salesPoints.map((point) => point.revenue));
  const selectedRevenue = salesPoints.reduce((sum, point) => sum + point.revenue, 0);
  const selectedOrders = salesPoints.reduce((sum, point) => sum + point.orders, 0);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const metric = (loading: boolean, error: boolean, value: string) => loading ? "Loading…" : error ? "Unavailable" : value;
  const kpis = [
    { label: "Sales · 30 days", value: metric(analyticsLoading, analyticsError, formatGHC(analytics?.totalRevenue ?? 0)), icon: TrendingUp },
    { label: "Orders · 30 days", value: metric(analyticsLoading, analyticsError, String(analytics?.totalOrders ?? 0)), icon: ShoppingBag },
    { label: "Live products", value: metric(productsLoading, productsError, String(approved)), icon: Package },
    { label: "Pending payout", value: metric(walletLoading, walletError, formatGHC(Number(wallet?.pending ?? 0))), icon: Clock },
  ];
  const tools = [
    { to: "/seller/products/new" as const, label: "Add product", icon: Plus },
    { to: "/seller/orders" as const, label: "Orders", icon: ShoppingBag },
    { to: "/seller/products" as const, label: "Products", icon: Package },
    { to: "/seller/pos" as const, label: "POS", icon: Store },
    { to: "/seller/pickup-stations" as const, label: "Pickup stations", icon: PackageCheck },
    { to: "/seller/messages" as const, label: "Messages", icon: MessageCircle },
    { to: "/seller/wallet" as const, label: "Wallet", icon: Wallet },
    { to: "/seller/reviews" as const, label: "Reviews", icon: Star },
    { to: "/seller/profile" as const, label: "Shop profile", icon: Settings },
    { to: "/seller/captions" as const, label: "AI captions", icon: Sparkles },
  ];
  const pipeline = [
    { label: "To prepare", value: toPack, tone: "bg-warning/15 text-warning-ink" },
    { label: "Dispatched / ready", value: onTheWay, tone: "bg-primary/10 text-primary" },
    { label: "Delivered", value: delivered, tone: "bg-success/15 text-success" },
  ];
  const tasks = [
    toPack > 0 && { to: "/seller/orders" as const, title: `${toPack} order${toPack === 1 ? "" : "s"} to prepare`, hint: "Review your orders and prepare items", icon: ShoppingBag, warn: true },
    lowStock.length > 0 && { to: "/seller/products" as const, title: `${lowStock.length} item${lowStock.length === 1 ? "" : "s"} running low`, hint: lowStock.slice(0, 2).map((p) => p.name).join(", "), icon: AlertTriangle, warn: true },
    pendingProducts > 0 && { to: "/seller/products" as const, title: `${pendingProducts} product${pendingProducts === 1 ? "" : "s"} in review`, hint: "Admin is checking them", icon: Clock, warn: false },
    !productsLoading && !productsError && approved === 0 && { to: "/seller/products/new" as const, title: "List your first product", hint: "Add a product to your shop", icon: Plus, warn: false },
  ].filter(Boolean) as { to: any; title: string; hint: string; icon: any; warn: boolean }[];

  return (
    <div className="dashboard-canvas mx-auto w-full min-w-0 max-w-7xl space-y-4 px-3 pb-8 pt-4 sm:px-5 lg:px-6">
      {/* Hero */}
      <section className="relative isolate min-w-0 overflow-hidden rounded-3xl bg-[#39206b] p-4 text-white sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-primary-foreground/10" />
        <div className="pointer-events-none absolute -bottom-20 right-24 h-40 w-40 rounded-full bg-primary-foreground/10" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/75">{greeting} · SELLER OVERVIEW</p>
            <h1 className="mt-2 break-words font-display text-2xl font-bold tracking-tight md:text-4xl">{shopName}</h1>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-white/80">A clear view of your sales, orders and shop activity.</p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button asChild size="sm" variant="secondary">
                <Link to="/seller/products/new"><Plus /> Add product</Link>
              </Button>
              {slug && (
                <>
                  <Button asChild size="sm" variant="outline" className="border-primary-foreground/40 bg-transparent text-white hover:bg-white/10 hover:text-white">
                    <a href={`https://wa.me/?text=${encodeURIComponent(`Shop ${shopName} on Kivora 🛍️ https://kivoragh.shop/shop/${slug}`)}`} target="_blank" rel="noreferrer"><Share2 /> Share</a>
                  </Button>
                  <Button asChild size="sm" variant="outline" className="border-primary-foreground/40 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground">
                    <a href={`https://kivoragh.shop/shop/${encodeURIComponent(slug)}`} target="_blank" rel="noopener noreferrer"><ExternalLink /> View public shop</a>
                  </Button>
                </>
              )}
              <PushToggle />
            </div>
          </div>
          <Link to="/seller/wallet" className="group min-w-0 rounded-2xl border border-white/15 bg-white/10 p-4 transition hover:bg-white/15 lg:min-w-56">
            <p className="flex items-center gap-1.5 text-xs font-semibold opacity-85"><Wallet className="h-3.5 w-3.5" /> Available balance</p>
            <p className="mt-1 break-words font-display text-2xl font-extrabold tracking-tight sm:text-3xl">{metric(walletLoading,walletError,formatGHC(Number(wallet?.balance ?? 0)))}</p>
            <p className="mt-1 flex items-center gap-1 text-xs font-bold">Manage payouts <ChevronRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" /></p>
          </Link>
        </div>
      </section>

      {/* KPIs */}
      <div className="grid min-w-0 grid-cols-2 gap-2 xl:grid-cols-4 sm:gap-3">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="group min-w-0 rounded-2xl border border-border bg-card p-3 sm:p-4">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground"><Icon className="h-5 w-5" /></span>
              <p className="mt-3 break-words font-display text-lg font-bold tracking-tight sm:text-xl">{k.value}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{k.label}</p>
            </div>
          );
        })}
      </div>

      {/* Pickup fulfillment partner entry */}
      <section className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3"><div className="flex min-w-0 flex-1 items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-600/10 text-emerald-700 dark:text-emerald-300"><PackageCheck size={24}/></span><div className="min-w-0"><h2 className="font-display text-lg font-bold">Pickup partner network</h2><p className="mt-1 text-sm text-muted-foreground">Find stations, negotiate handling fees and manage collection partnerships.</p></div></div><Link to="/seller/pickup-stations" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">Open pickup hub <ChevronRight size={17}/></Link></div>
        <div className="mt-4 grid grid-cols-2 gap-3"><div className="min-w-0 rounded-xl bg-muted/70 p-3"><p className="text-xs text-muted-foreground">Active partnerships</p><p className="mt-1 text-2xl font-bold tabular-nums">{pickupCount("active")}</p></div><div className="min-w-0 rounded-xl bg-muted/70 p-3"><p className="text-xs text-muted-foreground">Pending requests</p><p className="mt-1 text-2xl font-bold tabular-nums">{pickupCount("pending")}</p></div></div>
        {(pickup.isError||pickup.data?.active===null||pickup.data?.pending===null)&&<button className="mt-2 min-h-10 text-sm font-medium text-primary" onClick={()=>void pickup.refetch()}>Retry partnership counts</button>}
        <p className="mt-3 text-xs text-muted-foreground">Partner setup only. Customer pickup checkout and parcel operations are not enabled yet.</p>
      </section>

      {/* Sales performance */}
      <section className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,0.85fr)]">
        <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><BarChart3 className="h-5 w-5" /></span>
              <div>
                <h2 className="text-sm font-extrabold">Sales performance</h2>
                <p className="text-xs text-muted-foreground">Your real sales activity on Kivora</p>
              </div>
            </div>
            <div className="flex rounded-xl bg-muted p-1">
              <button type="button" onClick={() => setSalesRange(7)} aria-pressed={salesRange === 7} className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${salesRange === 7 ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>7 days</button>
              <button type="button" onClick={() => setSalesRange(30)} aria-pressed={salesRange === 30} className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${salesRange === 30 ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>30 days</button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 px-4 pt-4 sm:px-5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Sales in this period</p>
              <p className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl">{metric(analyticsLoading,analyticsError,formatGHC(selectedRevenue))}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Orders in this period</p>
              <p className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl">{metric(analyticsLoading,analyticsError,String(selectedOrders))}</p>
            </div>
          </div>
          {analyticsLoading ? <div role="status" className="m-4 h-40 animate-pulse rounded-xl bg-muted"><span className="sr-only">Loading sales chart</span></div> : analyticsError ? <p role="alert" className="p-5 text-sm text-muted-foreground">Sales chart unavailable.</p> : salesPoints.length > 0 ? (
            <div className="px-3 pb-4 pt-5 sm:px-5">
              <div className="flex h-36 min-w-0 items-end gap-1 sm:h-44 sm:gap-1.5">
                {salesPoints.map((point) => {
                  const height = point.revenue > 0 ? Math.max(5, (point.revenue / salesMax) * 100) : 2;
                  return (
                    <div key={point.date} className="group relative flex h-full min-w-0 flex-1 flex-col justify-end">
                      <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1.5 text-[10px] font-semibold text-background shadow-lg group-hover:block">
                        {point.label}: {formatGHC(point.revenue)} · {point.orders} orders
                      </div>
                      <div className="w-full rounded-t-md bg-primary/15 transition-colors group-hover:bg-primary/30" style={{ height: `${height}%` }}>
                        <div className="h-full w-full rounded-t-md bg-primary" style={{ opacity: point.revenue > 0 ? 1 : 0.18 }} />
                      </div>
                      {(salesRange === 7 || salesPoints.indexOf(point) % 5 === 0 || salesPoints.indexOf(point) === salesPoints.length - 1) && (
                        <span className="mt-2 truncate text-center text-[9px] font-medium text-muted-foreground sm:text-[10px]">{point.label}</span>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-[10px] text-muted-foreground">Hover or tap a bar to inspect its daily sales and order count.</p>
            </div>
          ) : (
            <div className="px-5 py-12 text-center">
              <BarChart3 className="mx-auto h-9 w-9 text-muted-foreground/40" />
              <p className="mt-2 text-sm font-semibold">No sales activity yet</p>
              <p className="mt-1 text-xs text-muted-foreground">Your sales chart will appear here when customers place orders.</p>
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm">
          <div className="flex items-center justify-between border-b border-border px-4 py-4">
            <div>
              <h2 className="text-sm font-extrabold">Top products</h2>
              <p className="text-xs text-muted-foreground">Best performers · last 30 days</p>
            </div>
            <Link to="/seller/products" aria-label="View all products" className="grid h-9 w-9 place-items-center rounded-xl bg-muted text-muted-foreground transition hover:bg-primary/10 hover:text-primary"><ArrowUpRight className="h-4 w-4" /></Link>
          </div>
          {analyticsLoading ? <div role="status" className="m-4 h-40 animate-pulse rounded-xl bg-muted"><span className="sr-only">Loading top products</span></div> : analyticsError ? <p role="alert" className="p-5 text-sm text-muted-foreground">Product performance unavailable.</p> : analytics?.topProducts?.length ? (
            <div className="divide-y divide-border">
              {analytics.topProducts.map((product, index) => (
                <div key={product.name} className="flex items-center gap-3 px-4 py-3">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted text-xs font-extrabold text-muted-foreground">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold">{product.name}</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">{product.qty} sold</p>
                  </div>
                  <p className="shrink-0 text-xs font-extrabold tabular-nums">{formatGHC(product.revenue)}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="px-4 py-10 text-center">
              <Package className="mx-auto h-8 w-8 text-muted-foreground/40" />
              <p className="mt-2 text-sm font-semibold">No product sales yet</p>
              <p className="mt-1 text-xs text-muted-foreground">Your top-selling products will show here.</p>
            </div>
          )}
          <div className="border-t border-border bg-muted/20 px-4 py-3">
            <p className="text-[10px] leading-relaxed text-muted-foreground">Figures are based on Kivora order records for your shop. Cancelled and unpaid orders are excluded.</p>
          </div>
        </div>
      </section>

      {/* Tools */}
      <section className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
        <div className="flex items-center justify-between px-1 pb-3"><h2 className="text-sm font-bold">Quick actions</h2><span className="text-[11px] font-medium text-muted-foreground">Manage your shop</span></div>
        <div className="grid min-w-0 grid-cols-3 gap-1 sm:grid-cols-4 sm:gap-2 2xl:grid-cols-5">
          {tools.map((t) => {
            const Icon = t.icon;
            return (
              <Link key={t.to} to={t.to} className="group flex min-h-20 min-w-0 flex-col items-center justify-center gap-2 rounded-xl p-2 text-center transition hover:bg-muted/60 active:scale-95">
                <span className="grid h-11 w-11 place-items-center rounded-2xl border border-primary/10 bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground sm:h-12 sm:w-12"><Icon className="h-5 w-5" /></span>
                <span className="text-[11px] font-semibold leading-tight sm:text-xs">{t.label}</span>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(250px,320px)] xl:items-start">
        {/* Orders */}
        <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-bold">Orders</h2>
            <Link to="/seller/orders" className="text-xs font-semibold text-primary">See all</Link>
          </div>
          <div className="grid min-w-0 grid-cols-3 gap-1.5 border-b border-border p-3">
            {pipeline.map((p) => (
              <div key={p.label} className={`min-w-0 rounded-xl px-2 py-2.5 ${p.tone}`}>
                <p className="font-display text-xl font-extrabold">{metric(ordersLoading,ordersError,String(p.value))}</p>
                <p className="text-[11px] font-semibold">{p.label}</p>
              </div>
            ))}
          </div>
          <div className="divide-y divide-border">
            {recentOrders.map((order) => (
              <Link key={order.id} to="/seller/orders/$id" params={{ id: order.id }} className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-3 transition hover:bg-muted/40">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground"><ShoppingBag className="h-4.5 w-4.5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 break-words text-sm font-semibold">{order.items?.map((item: any) => item.name).join(", ") || "Order"}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">#{order.order_number} · {new Date(order.created_at).toLocaleDateString()}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-bold">{formatGHC(order.subtotal)}</p>
                  <span className="mt-0.5 inline-block rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">{order.status}</span>
                </div>
              </Link>
            ))}
            {(ordersLoading || ordersError) && <p className="p-4 text-sm text-muted-foreground">{ordersLoading ? "Loading orders…" : "Unable to load orders."}</p>}
            {!ordersLoading && !ordersError && recentOrders.length === 0 && (
              <div className="px-4 py-10 text-center">
                <ShoppingBag className="mx-auto h-10 w-10 text-muted-foreground/50" />
                <p className="mt-2 text-sm font-semibold">No orders yet</p>
                <p className="text-xs text-muted-foreground">Share your shop on WhatsApp to get your first sale.</p>
              </div>
            )}
          </div>
        </section>

        {/* To-do */}
        <section className="space-y-3">
          <h2 className="px-1 text-sm font-bold">Needs your attention</h2>
          {productsLoading || ordersLoading || productsError || ordersError ? <p className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">Action summary {productsError || ordersError ? "unavailable" : "loading…"}</p> : tasks.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-5 text-center shadow-sm">
              <CheckCircle2 className="mx-auto h-9 w-9 text-success" />
              <p className="mt-2 text-sm font-bold">All caught up</p>
              <p className="text-xs text-muted-foreground">Nothing needs action right now.</p>
            </div>
          ) : tasks.map((t) => {
            const Icon = t.icon;
            return (
              <Link key={t.title} to={t.to} className={`flex items-center gap-3 rounded-2xl border p-3.5 shadow-sm transition active:scale-[0.99] ${t.warn ? "border-warning/30 bg-warning/5 hover:bg-warning/10" : "border-border bg-card hover:bg-muted/30"}`}>
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${t.warn ? "bg-warning/20 text-warning-ink" : "bg-primary/10 text-primary"}`}><Icon className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{t.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{t.hint}</p>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </Link>
            );
          })}
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">Total earned on Kivora</p>
            <p className="mt-1 font-display text-2xl font-extrabold">{metric(walletLoading,walletError,formatGHC(Number(wallet?.total_earned ?? 0)))}</p>
          </div>
        </section>
      </div>
    </div>
  );
}

const STEPS = ["Country", "Account", "Personal", "Review"];

function Stepper({ step }: { step: number }) {
  return (
    <div className="flex items-center gap-1 mb-6">
      {STEPS.map((_, i) => (
        <div key={i} className="flex items-center flex-1 last:flex-none">
          <div
            className={`w-3.5 h-3.5 rounded-full transition ${
              i <= step ? "bg-primary" : "bg-muted border border-border"
            }`}
          />
          {i < STEPS.length - 1 && (
            <div
              className={`h-1 flex-1 rounded-full transition ${
                i < step ? "bg-primary" : "bg-muted"
              }`}
            />
          )}
        </div>
      ))}
    </div>
  );
}

function ApplyForm({ userId, onApplied }: { userId: string; onApplied: () => void }) {
  const { user } = useAuth();
  const [step, setStep] = useState(0);
  const [country, setCountry] = useState("Ghana");
  const [shop, setShop] = useState("");
  const [phone, setPhone] = useState("");
  const [bio, setBio] = useState("");
  const [busy, setBusy] = useState(false);

  const next = () => setStep((s) => Math.min(s + 1, STEPS.length - 1));
  const back = () => setStep((s) => Math.max(s - 1, 0));

  const apply = async () => {
    if (!shop.trim()) {
      setStep(1);
      return toast.error("Shop name is required");
    }
    setBusy(true);
    const { error } = await supabase.from("seller_profiles").insert({
      user_id: userId,
      shop_name: shop.trim(),
      bio: bio.trim() || null,
      phone: phone.trim() || null,
      status: "pending",
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Application submitted! Admin will review shortly.");
    onApplied();
  };

  const titles = [
    { h: "Where do you sell from?", s: "Pick the country your shop operates in" },
    { h: "Your shop identity", s: "This name appears on your shop page and receipts" },
    { h: "How buyers reach you", s: "Add your WhatsApp line and a short shop story" },
    { h: "Review & submit", s: "Most shops are reviewed within 24 hours" },
  ];

  const field =
    "w-full border-2 border-border focus:border-primary rounded-xl px-4 py-3 outline-none bg-card transition";

  const perks = [
    { icon: ShieldCheck, t: "Verified MoMo payments", d: "Buyers approve on their phone. No fake alerts." },
    { icon: Truck, t: "Delivery across Ghana", d: "Clear fees for every region, set for you." },
    { icon: Calculator, t: "Free in-store POS", d: "Walk-in sales update your online stock." },
    { icon: MessageCircle, t: "Chat & order cards", d: "Turn \u201chow much?\u201d into a confirmed order." },
    { icon: Sparkles, t: "AI captions", d: "Ready-to-post WhatsApp and Instagram text." },
    { icon: BellRing, t: "SMS order alerts", d: "Know the moment a buyer orders." },
  ];

  return (
    <div className="mx-auto grid max-w-6xl gap-5 px-3 pb-10 pt-4 sm:px-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-8 lg:px-8 lg:pt-8">
      <section className="relative overflow-hidden rounded-[28px] bg-linear-to-br from-primary via-primary to-primary/80 p-5 text-primary-foreground shadow-xl shadow-primary/10 md:p-8">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-primary-foreground/10" />
        <p className="relative inline-flex items-center gap-1.5 rounded-full bg-primary-foreground/15 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em]"><BadgeCheck className="h-3.5 w-3.5" /> Sell on Kivora</p>
        <h1 className="relative mt-3 font-display text-2xl font-extrabold leading-tight tracking-tight md:text-4xl">Sell to shoppers across Ghana from one dashboard</h1>
        <p className="relative mt-3 max-w-lg text-sm leading-relaxed text-primary-foreground/85">Turn your shop into a 24/7 online store with verified Mobile Money, nationwide delivery and a free point of sale for walk-in customers.</p>
        <ul className="relative mt-5 grid gap-2.5 sm:grid-cols-2">
          {perks.map((p) => {
            const Icon = p.icon;
            return (
              <li key={p.t} className="flex gap-3 rounded-2xl bg-primary-foreground/10 p-3 backdrop-blur-sm">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary-foreground text-primary"><Icon className="h-4.5 w-4.5" /></span>
                <div className="min-w-0">
                  <p className="text-sm font-bold">{p.t}</p>
                  <p className="text-xs leading-snug text-white/80">{p.d}</p>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="relative mt-5 hidden overflow-hidden rounded-2xl bg-card text-foreground md:block">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/60 text-muted-foreground"><tr><th className="px-3 py-2 font-semibold"></th><th className="px-3 py-2 font-semibold">WhatsApp only</th><th className="px-3 py-2 font-bold text-primary">Kivora</th></tr></thead>
            <tbody>
              {[["Payments", "Fake alert risk", "Verified to the pesewa"], ["Reach", "Your contacts", "Buyers in every region"], ["Stock", "Manual counting", "Auto-synced with POS"], ["Selling", "Endless \u201chow much?\u201d", "1-tap order cards"]].map(([a, b, c]) => (
                <tr key={a} className="border-t border-border"><td className="px-3 py-2 font-semibold">{a}</td><td className="px-3 py-2 text-muted-foreground">{b}</td><td className="px-3 py-2 font-semibold">{c}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="lg:sticky lg:top-24 lg:self-start">
      <div className="bg-card border border-border rounded-3xl p-5 shadow-sm md:p-6">
        <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Step {step + 1} of {STEPS.length}</p>
        <Stepper step={step} />
        <h2 className="text-2xl font-extrabold text-foreground">{titles[step].h}</h2>
        <p className="text-muted-foreground text-sm mt-1">{titles[step].s}</p>

        <div className="mt-5 space-y-3">
          {step === 0 && (
            <label className="block">
              <span className="text-xs font-semibold text-muted-foreground">
                Select your country *
              </span>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className={`${field} mt-1`}
              >
                <option>Ghana</option>
                <option>Nigeria</option>
                <option>Kenya</option>
                <option>Côte d'Ivoire</option>
              </select>
              <p className="text-xs text-muted-foreground mt-2">
                Only for sellers registered &amp; selling in their own country.
              </p>
            </label>
          )}

          {step === 1 && (
            <>
              <label className="block">
                <span className="text-xs font-semibold text-muted-foreground">
                  Email Address *
                </span>
                <input
                  value={user?.email ?? ""}
                  readOnly
                  className={`${field} mt-1 bg-muted text-muted-foreground`}
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-muted-foreground">
                  Shop name *
                </span>
                <input
                  placeholder="e.g. Kofi Electronics"
                  value={shop}
                  onChange={(e) => setShop(e.target.value)}
                  className={`${field} mt-1`}
                />
              </label>
            </>
          )}

          {step === 2 && (
            <>
              <label className="block">
                <span className="text-xs font-semibold text-muted-foreground">
                  Phone number
                </span>
                <div className="mt-1 flex gap-2">
                  <span className="flex items-center px-4 rounded-xl border-2 border-border bg-muted font-semibold text-sm">
                    +233
                  </span>
                  <input
                    placeholder="24 000 0000"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className={field}
                  />
                </div>
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-muted-foreground">
                  About your shop
                </span>
                <textarea
                  placeholder="Tell buyers about your shop"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  rows={4}
                  className={`${field} mt-1`}
                />
              </label>
            </>
          )}

          {step === 3 && (
            <div className="space-y-2 text-sm">
              <Row label="Country" value={country} />
              <Row label="Email" value={user?.email ?? "—"} />
              <Row label="Shop name" value={shop || "—"} />
              <Row label="Phone" value={phone ? `+233 ${phone}` : "—"} />
              <p className="text-xs text-muted-foreground pt-2">
                Once submitted, an admin will review and approve your shop.
              </p>
            </div>
          )}
        </div>

        <div className="mt-6 flex gap-3">
          {step > 0 && (
            <button
              onClick={back}
              className="flex-1 border-2 border-border rounded-xl py-3 font-bold text-foreground hover:bg-muted transition"
            >
              Back
            </button>
          )}
          {step < STEPS.length - 1 ? (
            <button
              onClick={next}
              disabled={step === 1 && !shop.trim()}
              className="flex-1 bg-primary text-primary-foreground rounded-xl py-3 font-bold disabled:opacity-50 transition"
            >
              Next
            </button>
          ) : (
            <button
              onClick={apply}
              disabled={busy}
              className="flex-1 bg-primary text-primary-foreground rounded-xl py-3 font-bold disabled:opacity-60 transition"
            >
              {busy ? "Submitting…" : "Submit application"}
            </button>
          )}
        </div>
        <p className="mt-4 text-center text-xs text-muted-foreground">Questions? WhatsApp Kivora seller support on 0257573471.</p>
      </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between border-b border-border py-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold text-foreground text-right">{value}</span>
    </div>
  );
}
