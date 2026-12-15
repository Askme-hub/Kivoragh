import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { MessageCircle, Phone, HelpCircle, Info, Package, Mail, MessageSquareText, Ticket, Heart, Store, History, LayoutGrid, ChevronRight, Wallet, Shield, Settings, Gift, UserRound, MapPin, LogOut, Pencil, type LucideIcon } from "lucide-react";
import { useAuth, useIsAdmin } from "@/hooks/use-auth";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ReferenceAccountEmpty } from "@/components/ReferenceAccountEmpty";
import { SellerFollow } from "@/components/SellerFollow";
import { useStoreProducts } from "@/lib/stores";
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
  validateSearch:(search:Record<string,unknown>):{view?:"followed"}=>({view:search.view==="followed"?"followed":undefined}),
  head: () => ({ meta: [{ title: "My Account – Kivora Ghana" }, { name: "description", content: "Manage your Kivora profile, store credit, referrals, orders and account settings." }, { property: "og:title", content: "My Account – Kivora Ghana" }, { property: "og:description", content: "Your Kivora profile, orders, store credit and referrals in one place." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});



type AccountLink = "/messages" | "/referrals" | "/my-reviews" | "/vouchers" | "/recently-viewed" | "/help" | "/wishlist" | "/orders" | "/inbox" | "/categories" | "/seller" | "/settings";
type Shortcut = { icon: LucideIcon; label: string; to: AccountLink };

const money = formatGHC;

function Account() {
  const router = useRouter();
  const {view}=Route.useSearch();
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
      <AccountPolicies/>
    </div>
  );

  if(view==="followed")return <FollowedShops key={user.id} userId={user.id}/>;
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
        <Link to="/account" search={{view:"followed"}} className="reference-account-row flex min-h-16 items-center gap-4 px-4 text-base"><Store size={23}/><span className="flex-1">Followed Sellers</span><ChevronRight size={19}/></Link>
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
      <AccountPolicies/>
    </div>
  );
}

type FollowShop={user_id:string;shop_name:string;slug:string|null;logo_url:string|null};
function FollowedShops({userId}:{userId:string}){
  const q=useQuery({queryKey:["account-followed-shops",userId],queryFn:async()=>{
    const db=supabase as any;
    const {data,error}=await db.from("seller_follows").select("seller_id").eq("follower_id",userId).order("created_at",{ascending:false});
    if(error)throw error;
    const ids=(data??[]).map((r:{seller_id:string})=>r.seller_id);
    const followed=ids.length?await db.from("seller_profiles").select("user_id,shop_name,slug,logo_url").in("user_id",ids).eq("status","approved"):{data:[],error:null};
    if(followed.error)throw followed.error;
    const suggested=await db.from("seller_profiles").select("user_id,shop_name,slug,logo_url").eq("status","approved").order("created_at",{ascending:false}).limit(24);
    return {followed:(followed.data??[]) as FollowShop[],suggested:((suggested.data??[]) as FollowShop[]).filter(s=>s.user_id!==userId&&!ids.includes(s.user_id)).slice(0,6),suggestionsError:!!suggested.error};
  }});
  return <main className="reference-account-screen mx-auto max-w-3xl pb-8"><h1 className="reference-account-screen-title bg-card px-4 py-3 text-2xl font-bold">Followed Sellers</h1>
    {q.isPending?<div role="status" className="p-4"><div className="h-36 animate-pulse rounded bg-muted"/></div>:q.isError?<div className="p-4 text-center"><p>Unable to load followed sellers.</p><button type="button" onClick={()=>void q.refetch()} className="min-h-11 text-primary">Try again</button></div>:<>
      {q.data.followed.length?q.data.followed.map(shop=><FollowShopCard key={shop.user_id} shop={shop}/>):<ReferenceAccountEmpty kind="seller" title="You don't follow any seller !" description="All your followed sellers will be displayed here" action="Start Shopping"/>}
      <h2 className="px-2 pb-2 pt-8 text-sm font-medium text-muted-foreground">Suggested sellers for you</h2>
      {q.data.suggestionsError?<button type="button" onClick={()=>void q.refetch()} className="min-h-11 px-4 text-primary">Could not load suggestions. Retry</button>:q.data.suggested.length?q.data.suggested.map(shop=><FollowShopCard key={shop.user_id} shop={shop}/>):<p className="px-4 text-sm text-muted-foreground">No additional sellers available right now.</p>}
    </>}
  </main>;
}
function FollowShopCard({shop}:{shop:FollowShop}){
  const products=useStoreProducts(shop.user_id);
  const items=(products.data??[]).slice(0,3);
  const heading=<><span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-muted">{shop.logo_url?<img src={shop.logo_url} alt="" className="h-full w-full object-cover"/>:<Store size={20}/>}</span><span className="min-w-0 flex-1 break-words text-lg font-medium">{shop.shop_name}</span><ChevronRight size={17}/></>;
  return <section className="reference-follow-card mb-2 rounded bg-card px-2">{shop.slug?<Link to="/shop/$slug" params={{slug:shop.slug}} className="flex items-center gap-2 border-b border-border p-2">{heading}</Link>:<div className="flex items-center gap-2 border-b border-border p-2">{heading}</div>}
    <div className="border-b border-border px-2 py-3"><SellerFollow sellerId={shop.user_id}/></div>
    {products.isPending?<div className="m-3 h-16 animate-pulse rounded bg-muted"/>:products.isError?<button type="button" onClick={()=>void products.refetch()} className="min-h-11 px-3 text-sm text-primary">Retry products</button>:items.length?<div className="grid grid-cols-3 gap-2 py-3">{items.map(p=><Link key={p.id} to="/products/$id" params={{id:p.id}} className="min-w-0 text-center"><div className="aspect-square overflow-hidden">{p.image&&<img src={p.image} alt="" loading="lazy" className="h-full w-full object-contain"/>}</div><p className="truncate text-xs">{p.name}</p><p className="text-sm font-medium">{money(p.price)}</p></Link>)}</div>:<p className="px-4 py-5 text-center text-base leading-snug">No highlighted products yet, visit the seller page to see more</p>}
  </section>;
}

function AccountPolicies(){
  const policies=[{to:"/shipping",label:"Delivery information"},{to:"/returns",label:"Return policy"},{to:"/terms",label:"Terms & conditions"},{to:"/privacy",label:"Privacy policy"}] as const;
  return <section className="bg-card"><h2 className="border-b border-border px-4 py-3 text-sm font-medium text-muted-foreground">About Kivora</h2>{policies.map(p=><Link key={p.to} to={p.to} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-sm"><span>{p.label}</span><ChevronRight size={17} className="shrink-0 text-muted-foreground"/></Link>)}</section>;
}

function AccountRow({icon: Icon,label,to,hash}: Shortcut & {hash?: string}) {
  return <Link to={to} hash={hash} className="reference-account-row flex min-h-16 min-w-0 items-center gap-4 px-4 py-2 text-base font-medium hover:text-primary"><span className="grid h-7 w-7 shrink-0 place-items-center text-foreground"><Icon size={23}/></span><span className="min-w-0 flex-1 break-words">{label}</span><ChevronRight size={17} className="shrink-0 text-muted-foreground"/></Link>;
}
