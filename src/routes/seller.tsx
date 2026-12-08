import { createFileRoute, Navigate, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import {
  Package,
  Store,
  Plus,
  User,
  ShoppingBag,
  Wallet,
  Crown,
  MessageCircle,
  Star,
  TicketPercent,
  Calculator,
  PackageCheck,
  Users,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SubscriptionAlert } from "@/components/SubscriptionAlert";
import { WorkspaceShell, type WorkspaceItem } from "@/components/WorkspaceShell";
import { useAuth } from "@/hooks/use-auth";
import { useIsSeller } from "@/hooks/use-seller";

export const Route = createFileRoute("/seller")({
  component: SellerLayout,
  head: () => ({
    meta: [
      { title: "Seller Hub — Kivora Ghana" },
      {
        name: "description",
        content: "Manage your Kivora shop, products, orders, wallet and customer messages.",
      },
      { property: "og:title", content: "Seller Hub — Kivora Ghana" },
      { property: "og:description", content: "Manage your Kivora marketplace business." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/login" });
  },
});

function SellerLayout() {
  const { user, loading } = useAuth();
  const { data: isSeller, isLoading } = useIsSeller(user);
  const path = useRouterState({ select: (s) => s.location.pathname.replace(/\/$/, "") });

  if (loading || (user && isLoading)) {
    return <div role="status" className="mx-auto max-w-7xl space-y-4 p-4"><span className="sr-only">Loading seller workspace</span><div className="h-40 animate-pulse rounded-3xl bg-muted"/><div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[0,1,2,3].map(i=><div key={i} className="h-28 animate-pulse rounded-2xl bg-muted"/>)}</div></div>;
  }

  if (!user) return <Navigate to="/login" replace />;

  // Not an approved seller yet: only show the registration / application status screen.
  if (!isSeller) {
    if (path.startsWith("/seller/")) return <Navigate to="/seller" replace />;
    return (
      <div className="min-h-screen bg-background py-6">
        <Outlet />
      </div>
    );
  }

  // POS opens as a full-screen terminal without the workspace sidebar
  if (path === "/seller/pos" || path.startsWith("/seller/pos/")) {
    return <Outlet />;
  }

  const tabs: WorkspaceItem[] = [
    // Overview
    { to: "/seller", label: "Dashboard", icon: Store, exact: true, group: "Overview", quick: true },

    // Sell
    { to: "/seller/products", label: "Products", icon: Package, group: "Sell", quick: true },
    { to: "/seller/products/new", label: "Add product", icon: Plus, group: "Sell" },
    { to: "/seller/orders", label: "Orders", icon: ShoppingBag, group: "Sell", quick: true },
    { to: "/seller/pos", label: "POS", icon: Calculator, group: "Sell", quick: true },

    // Fulfillment
    { to: "/seller/pickup-stations", label: "Pickup Stations", icon: PackageCheck, group: "Fulfillment", quick: true },

    // Money
    { to: "/seller/wallet", label: "Wallet", icon: Wallet, group: "Money" },
    { to: "/seller/subscription", label: "Plans", icon: Crown, group: "Money" },
    { to: "/seller/coupons", label: "Coupons", icon: TicketPercent, group: "Money" },

    // Customers
    { to: "/seller/messages", label: "Messages", icon: MessageCircle, group: "Customers" },
    { to: "/seller/reviews", label: "Reviews", icon: Star, group: "Customers" },

    // Shop
    { to: "/seller/profile", label: "Shop profile", icon: User, group: "Shop" },
    { to: "/seller/staff", label: "Staff & Permissions", icon: Users, group: "Shop" },
  ];

  return (
    <WorkspaceShell
      role="Seller workspace"
      title="Kivora Seller"
      subtitle="Your business, one place"
      items={tabs}
    >
      <SubscriptionAlert />
      <Outlet />
    </WorkspaceShell>
  );
}
