import { Link, useRouterState, useRouter } from "@tanstack/react-router";
import {
  Home,
  LayoutGrid,
  ShoppingCart,
  Heart,
  UserCircle2,
  Package,
  Store,
  Shield,
  Menu,
  LogOut,
  LogIn,
  Wallet,
  Mail,
  Search,
  HelpCircle,
  Tag,
  MessageCircle,

  UtensilsCrossed,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useAuth, useIsAdmin } from "@/hooks/use-auth";
import { useIsSeller } from "@/hooks/use-seller";
import { useCategories } from "@/lib/categories";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { ThemeToggle } from "@/components/ThemeToggle";
import kivoraIcon from "@/assets/kivora-icon.png";
import { UserAvatar } from "@/components/UserAvatar";
import { InstallAppButton } from "@/components/InstallAppButton";
import { MessageBell } from "@/components/MessageBell";
import { useUnreadChatCount } from "@/lib/messages";

const accountItems = [
  { to: "/orders" as const, label: "Orders", icon: Package },
  { to: "/inbox" as const, label: "Inbox", icon: Mail },
  { to: "/messages" as const, label: "Messages", icon: MessageCircle },
  { to: "/wishlist" as const, label: "Wishlist", icon: Heart },
  { to: "/cart" as const, label: "Cart", icon: ShoppingCart },
];

function SectionLabel({
  children,
  action,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="mt-4 mb-2 flex items-center justify-between border-t border-border px-5 pt-4">
      <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
        {children}
      </p>
      {action}
    </div>
  );
}


export function AppDrawer() {
  const [open, setOpen] = useState(false);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const router = useRouter();
  const { user } = useAuth();
  const { data: isAdmin } = useIsAdmin(user);
  const { data: categories = [] } = useCategories();
  const { data: isSeller } = useIsSeller(user);
  const { data: chatUnread = 0 } = useUnreadChatCount(user?.id);

  // close on route change
  useEffect(() => {
    setOpen(false);
  }, [path]);

  const logout = async () => {
    await supabase.auth.signOut();
    toast.success("Signed out");
    setOpen(false);
    router.navigate({ to: "/login" });
  };

  const NavLink = ({
    to,
    label,
    icon: Icon,
    active,
    badge,
  }: {
    to: string;
    label: string;
    icon: typeof Home;
    active: boolean;
    badge?: number;
  }) => (
    <Link
      to={to}
      onClick={() => setOpen(false)}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-semibold transition ${
        active
          ? "bg-primary-soft text-primary"
          : "text-foreground/80 hover:bg-muted"
      }`}
    >
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted/70">
        <Icon size={20} strokeWidth={active ? 2.4 : 1.9} />
        {!!badge && badge > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] font-bold text-primary-foreground">
            {badge > 9 ? "9+" : badge}
          </span>
        )}
      </span>
      {label}
      {!!badge && badge > 0 && (
        <span className="ml-auto rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </Link>
  );

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost"
          aria-label="Open menu"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-card p-0 text-foreground transition hover:bg-muted active:scale-95"
        >
          <Menu size={22} strokeWidth={2} />
        </Button>
      </SheetTrigger>

      <SheetContent
        side="left"
        className="w-[88%] max-w-sm p-0 flex flex-col bg-background"
      >
        {/* Brand header */}
        <div className="bg-marketplace-band text-marketplace-band-foreground p-6 flex items-center gap-3">
          {user ? (
            <UserAvatar user={user} size={44} className="ring-2 ring-primary-foreground/50" />
          ) : (
            <img src={kivoraIcon} alt="Kivora" className="w-11 h-11 rounded-xl" />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-lg font-extrabold leading-tight">Kivora</p>
            <p className="text-xs opacity-90 truncate">
              {user ? user.email : "Welcome, guest"}
            </p>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-2">
          <div className="px-2 space-y-0.5">
            <NavLink to="/" label="Home" icon={Home} active={path === "/"} />
            <NavLink to="/categories" label="Shop Products" icon={LayoutGrid} active={path.startsWith("/categories")} />
            <NavLink to="/food" label="Food & groceries" icon={UtensilsCrossed} active={path.startsWith("/food")} />
            <NavLink to="/account" label="Account & Settings" icon={UserCircle2} active={path.startsWith("/account")} />
          </div>
          <SectionLabel>My Orders & Lists</SectionLabel>
          <div className="px-2 space-y-0.5">
            {accountItems.map(({ to, label, icon }) => (
              <NavLink key={to} to={to} label={label} icon={icon} active={path.startsWith(to)} badge={to === "/messages" ? chatUnread : undefined} />
            ))}
          </div>

          <SectionLabel
            action={
              <Link to="/categories" onClick={() => setOpen(false)} className="text-xs font-semibold text-primary">
                See All
              </Link>
            }
          >
            Our Categories
          </SectionLabel>
          <div className="px-2 space-y-0.5">
            {categories.length === 0 ? (
              <NavLink to="/categories" label="All Categories" icon={LayoutGrid} active={path.startsWith("/categories")} />
            ) : (
              categories.slice(0, 10).map((c) => (
                <Link
                  key={c.id}
                  to="/categories"
                  search={{ c: c.name }}
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-foreground/80 hover:bg-muted transition"
                >
                  <Tag size={18} className="text-muted-foreground" />
                  {c.name}
                </Link>
              ))
            )}
          </div>

          <div className="px-4 pt-3">
            <InstallAppButton />
          </div>

          <SectionLabel>Our Services</SectionLabel>
          <div className="px-2 space-y-0.5">
            <NavLink to="/seller" label="Sell on Kivora" icon={Store} active={path.startsWith("/seller")} />
            <NavLink to="/help" label="Help Center" icon={HelpCircle} active={path.startsWith("/help")} />
          </div>

          {isSeller && (
            <>
              <SectionLabel>Seller Dashboard</SectionLabel>
              <div className="px-2 space-y-0.5">
                <NavLink to="/seller" label="Overview" icon={Store} active={path === "/seller"} />
                <NavLink to="/seller/products" label="My Products" icon={Package} active={path.startsWith("/seller/products")} />
                <NavLink to="/seller/orders" label="Orders" icon={ShoppingCart} active={path.startsWith("/seller/orders")} />
                <NavLink to="/seller/messages" label="Messages" icon={MessageCircle} active={path.startsWith("/seller/messages")} badge={chatUnread} />
                <NavLink to="/seller/wallet" label="Wallet" icon={Wallet} active={path.startsWith("/seller/wallet")} />
                <NavLink to="/seller/subscription" label="Plans" icon={Tag} active={path.startsWith("/seller/subscription")} />
                <NavLink to="/seller/profile" label="Store Settings" icon={UserCircle2} active={path.startsWith("/seller/profile")} />
              </div>
            </>
          )}

          {isAdmin && (
            <>
              <SectionLabel>Admin</SectionLabel>
              <div className="px-2 space-y-0.5">
                <NavLink to="/admin" label="Admin Panel" icon={Shield} active={path.startsWith("/admin")} />
              </div>
            </>
          )}
        </nav>


        {/* Footer */}
        <div className="border-t border-border p-3 space-y-3">
          <div>
            <p className="px-1 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Appearance
            </p>
            <ThemeToggle />
          </div>
          {user ? (
            <Button variant="ghost"
              onClick={logout}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-sm font-semibold text-destructive hover:bg-destructive/10 transition"
            >
              <LogOut size={20} /> Logout
            </Button>
          ) : (
            <Link
              to="/login"
              className="flex w-full items-center gap-3 rounded-xl bg-primary px-3 py-3 text-sm font-bold text-primary-foreground"
            >
              <LogIn size={20} /> Log in / Sign up
            </Link>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Compact mobile storefront header with direct access to the full drawer. */
export function MobileTopBar() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { user } = useAuth();
  if (path === "/login" || path === "/search" || path === "/checkout") return null;
  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur-xl md:hidden">
      <div className="flex items-center gap-3 px-4 pb-2 pt-2">
        <AppDrawer />
        <Link to="/" aria-label="Kivora home" className="flex min-w-0 flex-1 items-center gap-2">
          <img src={kivoraIcon} alt="" className="h-8 w-8 shrink-0 rounded-lg object-contain"/>
          <span className="font-display text-2xl font-bold tracking-tight">Kivora<span className="text-primary">.</span></span>
        </Link>
        <Link to="/wishlist" aria-label="Wishlist" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-foreground hover:bg-muted"><Heart size={22}/></Link>
        {user && <div className="grid h-11 w-11 shrink-0 place-items-center"><MessageBell variant="mobile"/></div>}
      </div>
      <div className="px-4 pb-3">
        <Link to="/search" search={{ q: "" }} aria-label="Search products on Kivora" className="flex min-h-12 items-center gap-3 rounded-2xl border border-border bg-card px-4 transition hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary">
          <Search size={20} className="shrink-0 text-primary"/>
          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">Search products, brands and more</span>
        </Link>
      </div>
    </header>
  );
}

/** Scrollable hot-deal chips under the search bar (shared by mobile + desktop). */
export function HeaderChips({ desktop = false }: { desktop?: boolean }) {
  const { data: categories = [] } = useCategories();
  const base = desktop
    ? "flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold transition"
    : "flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[12px] font-bold transition active:scale-95";
  const soft = desktop ? "bg-muted text-foreground hover:bg-primary-soft hover:text-primary" : "border border-border bg-muted text-foreground hover:border-primary/40 hover:text-primary";
  return (
    <div className="overflow-x-auto scrollbar-none">
      <div className={`flex gap-2 ${desktop ? "py-2.5" : "px-3 pb-2.5"}`}>
{desktop && (
          <Link to="/food" className={`${base} ${soft}`}><UtensilsCrossed size={15}/> Food & groceries</Link>
        )}
        <Link to="/categories" className={`${base} bg-primary text-primary-foreground`}>
          <LayoutGrid size={13} /> All
        </Link>
        {categories.slice(0, 12).map((c) => (
          <Link key={c.id} to="/categories" search={{ c: c.name }} className={`${base} ${soft}`}>
            {c.image_url && <img src={c.image_url} alt="" className="h-4 w-4 rounded-full object-cover" />}
            {c.name}
          </Link>
        ))}
      </div>
    </div>
  );
}
