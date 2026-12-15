import { Link, useRouterState } from "@tanstack/react-router";
import { House, LayoutGrid, Heart, ShoppingCart, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { useShop } from "@/lib/store";

const tabs = [
  { to: "/", label: "Home", icon: House, exact: true },
  { to: "/categories", label: "Categories", icon: LayoutGrid },
  { to: "/cart", label: "Cart", icon: ShoppingCart, cart: true },
  { to: "/wishlist", label: "Wishlist", icon: Heart },
  { to: "/account", label: "Account", icon: UserRound },
] as const;

/** Compact, thumb-friendly navigation for phones. */
export function MobileBottomNav() {
  const path = useRouterState({ select: (s) => s.location.pathname.replace(/\/$/, "") || "/" });
  const count = useShop((s) => s.cartCount());
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (path === "/login" || path === "/checkout") return null;

  return (
    <nav
      aria-label="Mobile navigation"
      className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <div className="mx-auto flex max-w-xl px-1">
        {tabs.map((tab) => {
          const active =
            "exact" in tab ? path === tab.to : path === tab.to || path.startsWith(tab.to + "/");
          const Icon = tab.icon;
          return (
            <Link
              key={tab.to}
              to={tab.to}
              aria-current={active ? "page" : undefined}
              className={`mobile-bottom-tab relative flex min-h-[68px] flex-1 flex-col items-center justify-center gap-1 rounded-xl px-0.5 text-[11px] font-medium active:bg-muted ${active ? "is-active text-primary font-bold" : "text-foreground"}`}
            >
              <span className="relative flex h-7 w-10 items-center justify-center">
                <Icon size={24} strokeWidth={active ? 2.5 : 2} />
                {"cart" in tab && mounted && count > 0 && (
                  <span className="absolute right-0 top-0 flex h-[17px] min-w-[17px] -translate-y-0.5 translate-x-1 items-center justify-center rounded-full border-2 border-background bg-primary px-1 text-[9px] font-bold text-primary-foreground">
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </span>
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
