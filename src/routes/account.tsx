import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { MessageCircle, Phone, HelpCircle, Package, Mail, Star, Ticket, Heart, Store, History, LayoutGrid, ChevronRight, Wallet, Shield, Settings, Gift, UserRound, MapPin, LogOut, Pencil, type LucideIcon } from "lucide-react";
import { useAuth, useIsAdmin } from "@/hooks/use-auth";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PickupTransportQuotes } from "@/components/pickup/PickupTransportQuotes";
import { InstallAppButton } from "@/components/InstallAppButton";
import { formatGHC } from "@/lib/store";
import { useProfile } from "@/lib/profile";
import { useIsSeller } from "@/hooks/use-seller";
import { useSiteContent, telHref, waNumber } from "@/lib/site-content";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const Route = createFileRoute("/account")({
  component: Account,
  head: () => ({ meta: [{ title: "My Account – Kivora Ghana" }, { name: "description", content: "Manage your Kivora profile, store credit, referrals, orders and account settings." }, { property: "og:title", content: "My Account – Kivora Ghana" }, { property: "og:description", content: "Your Kivora profile, orders, store credit and referrals in one place." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});



type AccountLink = "/referrals" | "/my-reviews" | "/vouchers" | "/recently-viewed" | "/help" | "/wishlist" | "/orders" | "/inbox" | "/categories" | "/seller" | "/settings";
type Shortcut = { icon: LucideIcon; label: string; to: AccountLink };

const shortcuts: Shortcut[] = [
  { icon: Package, label: "Orders", to: "/orders" },
  { icon: Heart, label: "Wishlist", to: "/wishlist" },
  { icon: Mail, label: "Inbox", to: "/inbox" },
  { icon: Ticket, label: "Vouchers", to: "/vouchers" },
];
const shopping: Shortcut[] = [
  { icon: LayoutGrid, label: "Browse categories", to: "/categories" },
  { icon: History, label: "Recently viewed", to: "/recently-viewed" },
  { icon: Star, label: "Ratings & reviews", to: "/my-reviews" },
  { icon: Gift, label: "Invite & earn", to: "/referrals" },
];
const money = formatGHC;

function Account() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [showPickupQuotes,setShowPickupQuotes]=useState(false);
  const pickupQuoteAvailability=useQuery({queryKey:["pickup-transport-quotes",user?.id,"customer",0],enabled:!!user,queryFn:async()=>{const r=await (supabase as any).rpc("pickup_transport_quote_workspace",{_side:"customer",_offset:0});if(r.error)throw r.error;return r.data as {enabled:boolean;quotes:unknown[]};},retry:false,refetchOnWindowFocus:"always"});
  const { data: isAdmin } = useIsAdmin(user);
  const { data: isSeller } = useIsSeller(user);
  const { data: profile } = useProfile(user?.id);
  const site = useSiteContent();
  const [signingOut, setSigningOut] = useState(false);
  const credit = useQuery({
    queryKey: ["account-store-credit", user?.id],
    enabled: !!user?.id,
    staleTime: 15_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("marketing_wallets").select("promotional_balance").eq("user_id", user!.id).maybeSingle();
      if (error) throw error;
      return Number(data?.promotional_balance ?? 0);
    },
  });
  const logout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      toast.success("Signed out");
      await router.navigate({ to: "/login" });
    } catch { toast.error("Could not sign out. Please try again."); }
    finally { setSigningOut(false); }
  };
  if (loading) return <div aria-label="Loading account" role="status" className="mx-auto max-w-5xl space-y-3 px-3 py-5 sm:px-6"><div className="h-28 rounded-lg bg-muted"/><div className="h-32 rounded-lg bg-muted"/><div className="grid grid-cols-4 gap-2">{[0,1,2,3].map(i => <div key={i} className="h-24 rounded-lg bg-muted"/>)}</div><div className="h-52 rounded-lg bg-muted"/></div>;
  if (!user) return (
    <div className="mx-auto max-w-2xl space-y-3 px-3 py-3 sm:px-6">
      <div className="rounded-lg border border-border bg-card px-4 py-6 text-center sm:p-6">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-muted text-foreground"><UserRound size={36}/></div>
        <h1 className="mt-3 text-xl font-bold">Your Kivora account</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">Sign in to track orders and manage your account.</p>
        <Link to="/login" className="mt-5 inline-flex min-h-12 w-full max-w-xs items-center justify-center rounded-lg bg-primary px-5 font-bold text-primary-foreground">Log in / Sign up</Link>
        <Link to="/categories" className="mt-2 flex min-h-11 items-center justify-center text-sm font-semibold text-primary">Continue shopping</Link>
      </div>
      <section className="rounded-lg border border-border bg-card px-3 divide-y divide-border"><AccountRow icon={Heart} label="Wishlist" to="/wishlist"/><AccountRow icon={HelpCircle} label="Help & support" to="/help"/><AccountRow icon={Store} label="Sell on Kivora" to="/seller"/></section>
      <InstallAppButton/>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 py-3 text-xs text-muted-foreground"><Link to="/terms">Terms & conditions</Link><Link to="/privacy">Privacy policy</Link><Link to="/shipping">Delivery information</Link></div>
    </div>
  );

  const name = profile?.display_name || user.user_metadata?.display_name || user.email?.split("@")[0] || "Kivora shopper";
  const avatar = profile?.avatar_url ?? (user.user_metadata?.avatar_url as string | undefined);
  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-3 px-3 pb-8 pt-4 sm:px-6 sm:pt-6">
      <h1 className="text-xl font-bold sm:text-2xl">My account</h1>
      <section className="rounded-lg border border-border bg-card p-3 sm:p-5">
        <div className="flex min-w-0 items-center gap-3">
          {avatar ? <img src={avatar} alt="" className="h-16 w-16 shrink-0 rounded-lg border border-border object-cover sm:h-20 sm:w-20"/> : <div className="grid h-16 w-16 shrink-0 place-items-center rounded-lg bg-primary-soft text-2xl font-bold text-primary sm:h-20 sm:w-20">{String(name).charAt(0).toUpperCase()}</div>}
          <div className="min-w-0 flex-1"><p className="text-xs text-muted-foreground">Welcome back</p><h2 className="mt-1 break-words text-lg font-bold leading-tight sm:text-2xl">{name}</h2><p className="mt-1 break-all text-xs text-muted-foreground">{user.email || profile?.email || ""}</p></div>
          <Link to="/settings" aria-label="Edit profile" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-border hover:bg-muted"><Pencil size={18}/></Link>
        </div>
      </section>
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section className="rounded-lg border border-border bg-card p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-sm font-semibold"><Wallet size={19} className="text-primary"/> Store credit</h2><Link to="/referrals" className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-primary">Invite & earn <ChevronRight size={15}/></Link></div>
          <p className="break-words text-2xl font-bold tabular-nums" aria-live="polite">{credit.isPending?"Checking…":credit.isError?"Unavailable":money(credit.data??0)}</p>
          <p className="mt-1 text-xs text-muted-foreground">Use at checkout. Not withdrawable or transferable.</p>
          {credit.isError&&<button type="button" onClick={()=>void credit.refetch()} className="min-h-11 text-sm font-semibold text-primary">Retry balance</button>}
        </section>
        <section className="min-w-0 rounded-lg border border-border bg-card p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-base font-bold">My shopping</h2><Link to="/orders" className="inline-flex min-h-11 items-center text-xs font-semibold text-primary">View orders <ChevronRight size={14}/></Link></div>
          <div className="grid min-w-0 grid-cols-4 gap-1.5 min-[400px]:gap-2">
            {shortcuts.map(({icon: Icon,label,to}) => <Link key={to} to={to} className="flex min-h-[84px] min-w-0 flex-col items-center justify-center gap-2 px-1 py-2 text-center"><Icon size={23} className="shrink-0 text-foreground"/><span className="break-words text-xs font-medium">{label}</span></Link>)}
          </div>
        </section>
      </div>
      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        <section className="min-w-0 rounded-lg border border-border bg-card p-3 sm:p-4">
          <h2 className="mb-1 text-base font-bold">Shopping & rewards</h2>
          <div className="divide-y divide-border">{shopping.map(item => <AccountRow key={item.to} {...item}/>)}</div>
        </section>
        <section className="min-w-0 rounded-lg border border-border bg-card p-3 sm:p-4">
          <h2 className="mb-1 text-base font-bold">Account & support</h2>
          <div className="divide-y divide-border">
            <AccountRow icon={Settings} label="Account settings" to="/settings"/>
            <AccountRow icon={MapPin} label="Saved delivery addresses" to="/settings" hash="delivery-addresses"/>
            <AccountRow icon={HelpCircle} label="Help & support" to="/help"/>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
            {site.phone_primary && <a href={telHref(site.phone_primary)} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-2 text-xs font-semibold"><Phone size={16} className="text-primary"/> Call support</a>}
            {site.whatsapp && <a href={`https://wa.me/${waNumber(site.whatsapp)}`} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-2 text-xs font-semibold"><MessageCircle size={16} className="text-success-ink"/> WhatsApp</a>}
          </div>
        </section>
      </div>
      {pickupQuoteAvailability.isSuccess&&(pickupQuoteAvailability.data.enabled||pickupQuoteAvailability.data.quotes?.length>0)&&<section className="rounded-lg border border-border bg-card p-3 sm:p-4"><button type="button" aria-expanded={showPickupQuotes} onClick={()=>setShowPickupQuotes(v=>!v)} className="flex min-h-11 w-full items-center gap-3 text-left"><Package size={20} className="shrink-0 text-primary"/><span className="flex-1 font-semibold">Pickup quotations</span><ChevronRight size={16}/></button>{showPickupQuotes&&<div className="mt-3"><PickupTransportQuotes key={user.id} userId={user.id} side="customer"/></div>}</section>}
      <section className="rounded-lg border border-border bg-card p-3 sm:p-4">
        <h2 className="mb-2 text-base font-bold">Business</h2>
        <Link to="/seller" className="flex min-h-16 items-center gap-3 rounded-lg bg-primary-soft p-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-card text-primary"><Store size={21}/></span><span className="min-w-0 flex-1"><span className="block text-sm font-bold">{isSeller ? "Open Seller Hub" : "Sell on Kivora"}</span><span className="mt-1 block text-xs text-muted-foreground">{isSeller ? "Manage your shop and sales" : "Start your own shop"}</span></span><ChevronRight size={18} className="shrink-0 text-primary"/></Link>
        <Link to="/staff-invite" className="mt-2 flex min-h-12 items-center gap-3 rounded-lg border border-border px-3 text-sm font-semibold"><Store size={20} className="shrink-0 text-primary"/><span className="flex-1">My store memberships</span><ChevronRight size={18}/></Link>
        {isAdmin && <Link to="/admin" className="mt-2 flex min-h-12 items-center gap-3 rounded-lg border border-border px-3 text-sm font-semibold"><Shield size={20} className="shrink-0 text-primary"/><span className="flex-1">Open Admin Panel</span><ChevronRight size={18}/></Link>}
      </section>
      <InstallAppButton/>
      <button type="button" disabled={signingOut} onClick={logout} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border border-border bg-card text-sm font-bold text-destructive hover:bg-destructive/5 disabled:opacity-50"><LogOut size={18}/>{signingOut ? "Signing out…" : "Log out"}</button>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 py-3 text-xs text-muted-foreground"><Link to="/terms">Terms & conditions</Link><Link to="/privacy">Privacy policy</Link><Link to="/shipping">Delivery information</Link></div>
    </div>
  );
}

function AccountRow({icon: Icon,label,to,hash}: Shortcut & {hash?: string}) {
  return <Link to={to} hash={hash} className="flex min-h-14 min-w-0 items-center gap-3 py-2 text-sm font-medium hover:text-primary"><span className="grid h-9 w-9 shrink-0 place-items-center text-foreground"><Icon size={18}/></span><span className="min-w-0 flex-1 break-words">{label}</span><ChevronRight size={17} className="shrink-0 text-muted-foreground"/></Link>;
}
