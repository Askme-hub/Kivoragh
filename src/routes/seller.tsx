import { createFileRoute, Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import {
  Package,
  Plus,
  User,
  ShoppingBag,
  Wallet,
  Crown,
  MessageCircle,
  Star,
  TicketPercent,
  Calculator,
  Users,
  LayoutDashboard, MapPin, Sparkles, ChefHat,
} from "lucide-react";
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
  ssr: false,
});

function SellerLayout() {
  const { user, loading } = useAuth();
  const role=useIsSeller(user);
  const isSeller=role.data;
  const isLoading=role.isPending;
  const path = useRouterState({ select: (s) => s.location.pathname.replace(/\/$/, "") });

  if (loading || (user && isLoading)) {
    return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;
  }

  if (!user) return <Navigate to="/login" replace />;

  if(role.isError)return <div role="alert" className="mx-auto mt-8 max-w-md space-y-3 rounded-xl border border-border bg-card p-5"><h1 className="font-bold">Unable to verify seller access</h1><p className="text-sm text-muted-foreground">Your account is still signed in. Check your connection and retry.</p><button type="button" onClick={()=>role.refetch()} className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">Retry access check</button></div>;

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
  if (path === "/seller/restaurant" || path === "/seller/pos" || path.startsWith("/seller/pos/")) {
    return <Outlet />;
  }

  const tabs: WorkspaceItem[] = [
    // Overview
    { to: "/seller", label: "Dashboard", icon: LayoutDashboard, exact: true, group: "Overview", quick: true },

    // Sell
    { to: "/seller/products", label: "Products", icon: Package, group: "Operations", quick: true },
    { to: "/seller/products/new", label: "Add product", icon: Plus, group: "Operations" },
    { to: "/seller/orders", label: "Orders", icon: ShoppingBag, group: "Operations", quick: true },
    { to: "/seller/pickup", label: "Pickup & logistics", icon: MapPin, group: "Operations", quick: true },
    { to: "/seller/pos", label: "POS", icon: Calculator, group: "Operations" },
    { to: "/seller/restaurant", label: "Restaurant", icon: ChefHat, group: "Operations" },

    // Money
    { to: "/seller/wallet", label: "Wallet", icon: Wallet, group: "Finance", quick: true },
    { to: "/seller/subscription", label: "Plans", icon: Crown, group: "Finance" },
    { to: "/seller/coupons", label: "Coupons", icon: TicketPercent, group: "Marketing" },
    { to: "/seller/captions", label: "AI captions", icon: Sparkles, group: "Marketing" },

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
      title="Kivora Seller Centre"
      subtitle="Commerce & fulfillment"
      items={tabs}
    >
      <SubscriptionAlert />
      <Outlet />
    </WorkspaceShell>
  );
}
