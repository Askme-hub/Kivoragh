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

/** Home-specific silhouettes to match the mobile reference without changing navigation behavior. */
function ReferenceHomeIcon({active}:{active:boolean}) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path fill={active?"currentColor":"none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="miter" d="M12 2 1 11h4v10h5v-7h4v7h5V11h4L12 2Z" />
    </svg>
  );
}
function ReferenceCategoriesIcon({active}:{active:boolean}) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <rect x="3.5" y="3" width="17" height="18" rx=".7" fill={active?"currentColor":"none"}/>
      <path d="M7.5 7.5h1M12 7.5h5M7.5 12h1M12 12h5M7.5 16.5h1M12 16.5h5" stroke={active?"var(--card)":"currentColor"}/>
    </svg>
  );
}
function ReferenceAccountIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="10.5" cy="6.5" r="4.5" />
      <path d="M2 21v-2a8.5 8.5 0 0 1 14-6.5M2 21h9" />
      <circle cx="18.5" cy="17.5" r="4.5" fill="currentColor" stroke="none" />
      <path d="m16.5 17.5 1.5 1.5 2.6-3" stroke="var(--card)" strokeWidth="1.5" />
    </svg>
  );
}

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
                {tab.to === "/" ? <ReferenceHomeIcon active={active}/> : tab.to === "/categories" ? <ReferenceCategoriesIcon active={active}/> : tab.to === "/account" ? <ReferenceAccountIcon /> : <Icon size={24} fill={active?"currentColor":"none"} strokeWidth={active ? 2.5 : 2} />}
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
