import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Navigate, Outlet, Link } from "@tanstack/react-router";
import { Package, ShoppingBag, Mail, Store, ArrowDownToLine, LayoutGrid, Image as ImageIcon, Gauge, Wallet, TicketPercent, Zap , Crown, LifeBuoy, Truck, MessageSquareDot, Flag, Users, FileText, Gift, ChefHat } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, useIsAdmin } from "@/hooks/use-auth";
import { WorkspaceShell, type WorkspaceItem } from "@/components/WorkspaceShell";

export const Route = createFileRoute("/admin")({
  ssr: false,
  component: AdminLayout,
  head: () => ({ meta: [
    { title: "Admin Workspace — Kivora Ghana" },
    { name: "description", content: "Kivora marketplace operations and administration workspace." },
    { property: "og:title", content: "Admin Workspace — Kivora Ghana" },
    { property: "og:description", content: "Kivora marketplace operations workspace." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex, nofollow" },
  ] }),

});

function AdminLayout() {
  const { user, loading } = useAuth();
  const role = useIsAdmin(user);
  const { data: c } = useQuery({
    queryKey: ["admin-nav-counts", user?.id],
    enabled: !!user && role.data === true,
    refetchInterval: 60000,
    queryFn: async () => {
      const n = async (q: any) => { const result = await q; return result.error ? undefined : result.count ?? undefined; };
      const [products, sellers, payouts, issues, reports] = await Promise.all([
        n(supabase.from("products").select("id", { count: "exact", head: true }).eq("approval_status", "pending")),
        n(supabase.from("seller_profiles").select("user_id", { count: "exact", head: true }).eq("status", "pending")),
        n(supabase.from("withdrawal_requests").select("id", { count: "exact", head: true }).eq("status", "pending")),
        n(supabase.from("order_issues").select("id", { count: "exact", head: true }).eq("status", "open")),
        n(supabase.from("chat_reports").select("id", { count: "exact", head: true }).eq("status", "open")),
      ]);
      return { products, sellers, payouts, issues, reports };
    },
  });
  if (loading || (user && role.isPending)) return <div role="status" className="p-6 text-sm text-muted-foreground">Checking admin access…</div>;
  if (!user) return <Navigate to="/login" replace/>;
  if (role.isError) return <div className="p-6 text-sm">Could not verify admin access. <button type="button" onClick={()=>role.refetch()} className="min-h-11 font-semibold text-primary">Retry</button></div>;
  if (role.data !== true) return <div role="alert" className="mx-auto max-w-md space-y-4 rounded-xl border border-border bg-card p-6 mt-8"><h1 className="text-xl font-bold">Administrator access required</h1><p className="text-sm text-muted-foreground">You are signed in, but this account does not have the administrator role. If you believe this is incorrect, retry the access check.</p><button type="button" onClick={()=>role.refetch()} className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">Retry access check</button><Link to="/portal" className="block text-sm font-semibold text-primary">Return to portal home</Link></div>;
  const tabs: WorkspaceItem[] = [
    { to: "/admin" as const, label: "Overview", icon: Gauge, exact: true, group: "Dashboard", quick: true },
    { to: "/admin/users" as const, label: "Users & Roles", icon: Users, group: "Dashboard" },
    { to: "/admin/content" as const, label: "Site Content", icon: FileText, group: "Dashboard" },
    { to: "/admin/orders" as const, label: "Orders", icon: ShoppingBag, group: "Dashboard", quick: true },
    { to: "/admin/issues" as const, label: "Issues", icon: LifeBuoy, group: "Dashboard", badge: c?.issues },
    { to: "/admin/reports" as const, label: "Chat Reports", icon: Flag, group: "Dashboard", badge: c?.reports },
    { to: "/admin/products" as const, label: "Products", icon: Package, group: "Catalogue", badge: c?.products, quick: true },
    { to: "/admin/categories" as const, label: "Categories", icon: LayoutGrid, group: "Catalogue" },
    { to: "/admin/banners" as const, label: "Banners", icon: ImageIcon, group: "Catalogue" },
    { to: "/admin/sellers" as const, label: "Sellers", icon: Store, group: "Sellers", badge: c?.sellers, quick: true },
    { to: "/admin/subscriptions" as const, label: "Subscriptions", icon: Crown, group: "Sellers" },
    { to: "/admin/restaurants" as const, label: "Restaurant plans", icon: ChefHat, group: "Sellers" },
    { to: "/admin/messages" as const, label: "Messages", icon: Mail, group: "Sellers" },
    { to: "/admin/finance" as const, label: "Finance", icon: Wallet, group: "Money" },
    { to: "/admin/withdrawals" as const, label: "Payouts", icon: ArrowDownToLine, group: "Money", badge: c?.payouts, quick: true },
    { to: "/admin/delivery" as const, label: "Delivery Fees", icon: Truck, group: "Money" },
    { to: "/admin/coupons" as const, label: "Coupons", icon: TicketPercent, group: "Marketing" },
    { to: "/admin/flash-sales" as const, label: "Flash Sales", icon: Zap, group: "Marketing" },
    { to: "/admin/popups" as const, label: "Pop-ups", icon: MessageSquareDot, group: "Marketing" },
    { to: "/admin/referrals" as const, label: "Referrals", icon: Gift, group: "Marketing" },
  ];

  return (
    <WorkspaceShell role="Admin workspace" title="Kivora Control" subtitle="Marketplace operations" items={tabs} tone="admin">
      <Outlet />
    </WorkspaceShell>
  );
}
