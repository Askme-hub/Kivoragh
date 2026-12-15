import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { MessageCircle, Phone, HelpCircle, Info, Package, Mail, MessageSquareText, Ticket, Heart, Store, History, LayoutGrid, ChevronRight, Wallet, Shield, Settings, Gift, UserRound, MapPin, LogOut, Pencil, type LucideIcon } from "lucide-react";
import { useAuth, useIsAdmin } from "@/hooks/use-auth";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AppDrawer } from "@/components/AppDrawer";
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



type AccountLink = "/messages" | "/referrals" | "/my-reviews" | "/vouchers" | "/recently-viewed" | "/help" | "/wishlist" | "/orders" | "/inbox" | "/categories" | "/seller" | "/settings";
type Shortcut = { icon: LucideIcon; label: string; to: AccountLink };

const money = formatGHC;

function Account() {
  const router = useRouter();
  const { user, loading } = useAuth();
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
      <section className="rounded-lg border border-border bg-card px-3 divide-y divide-border"><AccountRow icon={Heart} label="Wishlist" to="/wishlist"/><AccountRow icon={HelpCircle} label="Help & support" to="/help"/><a href="https://seller.kivoragh.shop/seller" className="flex min-h-12 items-center gap-3 text-sm font-medium"><Store size={20}/><span className="flex-1">Sell on Kivora</span><ChevronRight size={16}/></a></section>
      <div className="flex items-center justify-between md:hidden"><span className="text-sm">More options & appearance</span><AppDrawer/></div>
      <InstallAppButton/>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 py-3 text-xs text-muted-foreground"><Link to="/terms">Terms & conditions</Link><Link to="/privacy">Privacy policy</Link><Link to="/shipping">Delivery information</Link></div>
    </div>
  );

  const name = profile?.display_name || user.user_metadata?.display_name || user.email?.split("@")[0] || "Kivora shopper";
  return (
    <div className="reference-account mx-auto w-full min-w-0 max-w-3xl space-y-2 bg-muted/40 pb-8 sm:mt-4">
      <section className="reference-account-profile bg-card px-4 py-5 sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><h1 className="break-words text-xl font-bold sm:text-2xl">Welcome {name}!</h1><p className="mt-1 break-all text-base text-primary">{user.email || profile?.email || ""}</p></div>
          <Link to="/settings" aria-label="Edit profile" className="hidden h-11 w-11 shrink-0 place-items-center text-muted-foreground md:grid"><Pencil size={20}/></Link>
        </div>
        <Link to="/referrals" className="reference-account-credit mt-5 flex min-h-12 items-center gap-3 text-base font-semibold text-primary"><Wallet size={25} className="shrink-0"/><span className="min-w-0 flex-1 break-words">Kivora store credit balance: <span aria-live="polite">{credit.isPending?"Checking…":credit.isError?"Unavailable":money(credit.data??0)}</span></span><ChevronRight size={18}/></Link>
        {credit.isError&&<button type="button" onClick={()=>void credit.refetch()} className="min-h-11 text-sm font-semibold text-primary">Retry balance</button>}
      </section>
      <div className="reference-account-support grid grid-cols-2 gap-2 px-3 py-3 sm:px-4">
        <Link to="/help" className="flex min-h-14 items-center justify-center gap-2 rounded-md bg-primary px-2 text-base font-semibold text-primary-foreground"><MessageSquareText size={22} className="shrink-0"/> Contact Support</Link>
        {site.whatsapp ? <a href={`https://wa.me/${waNumber(site.whatsapp)}`} target="_blank" rel="noopener noreferrer" className="flex min-h-14 items-center justify-center gap-2 rounded-md border border-green-600 bg-card px-2 text-base font-semibold text-green-600"><MessageCircle size={22} className="shrink-0"/> WhatsApp</a> : site.phone_primary ? <a href={telHref(site.phone_primary)} className="flex min-h-14 items-center justify-center gap-2 rounded-md border border-border bg-card px-2 font-semibold"><Phone size={22}/> Call support</a> : <Link to="/inbox" className="flex min-h-14 items-center justify-center gap-2 rounded-md border border-border bg-card px-2 font-semibold"><Mail size={22}/> Inbox</Link>}
      </div>
      <section className="bg-card">
        <h2 className="border-b border-border px-4 py-3 text-sm font-medium text-muted-foreground">Need Assistance?</h2>
        <AccountRow icon={Info} label="Help & Support" to="/help"/>
      </section>
      <section className="bg-card">
        <h2 className="border-b border-border px-4 py-3 text-sm font-medium text-muted-foreground">My Kivora Account</h2>
        <AccountRow icon={Package} label="Orders" to="/orders"/>
        <AccountRow icon={Mail} label="Inbox" to="/inbox"/>
        <AccountRow icon={MessageSquareText} label="Ratings & Reviews" to="/my-reviews"/>
        <AccountRow icon={Ticket} label="Vouchers" to="/vouchers"/>
        <AccountRow icon={Heart} label="Wishlist" to="/wishlist"/>
        <FollowedShops userId={user.id}/>
        <AccountRow icon={MessageCircle} label="Messages" to="/messages"/>
        <AccountRow icon={History} label="Recently viewed" to="/recently-viewed"/>
        <AccountRow icon={Gift} label="Invite & earn" to="/referrals"/>
      </section>
      <section className="bg-card">
        <h2 className="border-b border-border px-4 py-3 text-sm font-medium text-muted-foreground">Account settings</h2>
        <AccountRow icon={Settings} label="Account settings" to="/settings"/>
        <AccountRow icon={MapPin} label="Saved delivery addresses" to="/settings" hash="delivery-addresses"/>
        <AccountRow icon={LayoutGrid} label="Browse categories" to="/categories"/>
      </section>
      <section className="bg-card">
        <h2 className="border-b border-border px-4 py-3 text-sm font-medium text-muted-foreground">Business</h2>
        <a href="https://seller.kivoragh.shop/seller" className="flex min-h-16 items-center gap-4 px-4 text-base"><Store size={23}/><span className="flex-1">{isSeller?"Open Seller Hub":"Sell on Kivora"}</span><ChevronRight size={19}/></a>
        <Link to="/staff-invite" className="flex min-h-16 items-center gap-4 px-4 text-base"><Store size={23}/><span className="flex-1">My store memberships</span><ChevronRight size={19}/></Link>
        {isAdmin&&<a href="https://admin.kivoragh.shop/admin" className="flex min-h-16 items-center gap-4 px-4 text-base"><Shield size={23}/><span className="flex-1">Open Admin Panel</span><ChevronRight size={19}/></a>}
      </section>
      <div className="space-y-3 px-4 py-3"><div className="flex items-center justify-between md:hidden"><span className="text-sm">More options & appearance</span><AppDrawer/></div><InstallAppButton/><button type="button" disabled={signingOut} onClick={logout} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-md border border-border bg-card font-semibold text-destructive disabled:opacity-50"><LogOut size={18}/>{signingOut?"Signing out…":"Log out"}</button></div>
      <div className="flex flex-wrap justify-center gap-4 px-4 py-3 text-xs text-muted-foreground"><Link to="/terms">Terms & conditions</Link><Link to="/privacy">Privacy policy</Link><Link to="/shipping">Delivery information</Link></div>
    </div>
  );
}

function FollowedShops({userId}:{userId:string}){
  const [open,setOpen]=useState(false);
  const q=useQuery({queryKey:["account-followed-shops",userId],enabled:open,queryFn:async()=>{
    const db=supabase as any;
    const {data,error}=await db.from("seller_follows").select("seller_id").eq("follower_id",userId).order("created_at",{ascending:false});
    if(error)throw error;
    const ids=(data??[]).map((r:{seller_id:string})=>r.seller_id);
    if(!ids.length)return [];
    const shops=await db.from("seller_profiles").select("user_id,shop_name,slug,logo_url").in("user_id",ids).eq("status","approved");
    if(shops.error)throw shops.error;
    return (shops.data??[]) as {user_id:string;shop_name:string;slug:string|null;logo_url:string|null}[];
  }});
  return <div><button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)} className="reference-account-row flex min-h-16 w-full items-center gap-4 px-4 text-left text-base"><Store size={23}/><span className="flex-1">Followed sellers</span><ChevronRight size={19} className={open?"rotate-90":""}/></button>{open&&<div className="space-y-2 border-t border-border bg-muted/30 p-4">{q.isPending?<p className="text-sm">Loading followed sellers…</p>:q.isError?<button type="button" className="text-primary" onClick={()=>void q.refetch()}>Retry followed sellers</button>:!q.data?.length?<p className="text-sm text-muted-foreground">No followed shops available yet.</p>:q.data.map(shop=><div key={shop.user_id} className="flex items-center gap-3 rounded-md bg-card p-3">{shop.logo_url?<img src={shop.logo_url} alt="" className="h-10 w-10 rounded object-cover"/>:<Store size={23}/>}<span className="min-w-0 flex-1 break-words">{shop.shop_name}</span>{shop.slug&&<Link to="/shop/$slug" params={{slug:shop.slug}} className="text-sm font-semibold text-primary">Visit</Link>}</div>)}</div>}</div>;
}

function AccountRow({icon: Icon,label,to,hash}: Shortcut & {hash?: string}) {
  return <Link to={to} hash={hash} className="reference-account-row flex min-h-16 min-w-0 items-center gap-4 px-4 py-2 text-base font-medium hover:text-primary"><span className="grid h-7 w-7 shrink-0 place-items-center text-foreground"><Icon size={23}/></span><span className="min-w-0 flex-1 break-words">{label}</span><ChevronRight size={17} className="shrink-0 text-muted-foreground"/></Link>;
}
