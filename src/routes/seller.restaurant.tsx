import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChefHat, ClipboardList, QrCode, Crown, ArrowLeft } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useSellerProfile } from "@/hooks/use-seller";
import { supabase } from "@/integrations/supabase/client";
import { DineInSettings } from "@/components/DineInSettings";
import { DiningLiveOwner } from "@/components/DiningLive";
import { RestaurantPlanSellerPreview } from "@/components/RestaurantSubscriptionPlans";

type Tab = "orders" | "tables" | "plan";
export const Route = createFileRoute("/seller/restaurant")({
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } => ({
    tab: search.tab === "tables" || search.tab === "plan" ? search.tab : "orders",
  }),
  component: RestaurantWorkspace,
  head: () => ({ meta: [{title:"Restaurant – Kivora"}, {name:"robots",content:"noindex"}] }),
});
const tabs = [{id:"orders",label:"Orders",icon:ClipboardList},{id:"tables",label:"Tables & menu",icon:QrCode},{id:"plan",label:"Restaurant plan",icon:Crown}] as const;

function RestaurantWorkspace(){
 const {tab="orders"}=Route.useSearch();
 const {user}=useAuth();
 const profile=useSellerProfile(user);
 const food=useQuery({
   queryKey:["restaurant-food-status",user?.id],
   enabled:!!user,
   queryFn:async()=>{
     const {data,error}=await (supabase as any).from("food_seller_settings").select("is_food_seller").eq("seller_id",user!.id).maybeSingle();
     if(error)throw Error("Food settings unavailable");
     return data as {is_food_seller:boolean}|null;
   },
 });
 const shop=profile.data;
 const eligible=!!user&&shop?.status==="approved"&&!!food.data?.is_food_seller;
 const slug=(shop as any)?.slug as string|undefined;
 return <main className="mx-auto min-h-screen max-w-6xl space-y-4 p-4 pb-8 sm:p-6">
   <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
     <div className="flex items-center gap-3"><div className="grid h-12 w-12 place-items-center rounded-xl bg-primary text-primary-foreground"><ChefHat size={26}/></div><div><h1 className="text-xl font-bold">Restaurant</h1><p className="text-sm text-muted-foreground">{shop?.shop_name||"Kivora dining"}</p></div></div>
     <Link to="/seller" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold"><ArrowLeft size={16}/> Seller home</Link>
   </header>
   <nav aria-label="Restaurant workspace" className="grid grid-cols-3 gap-2">
     {tabs.map(t=><Link key={t.id} to="/seller/restaurant" search={{tab:t.id}} aria-current={tab===t.id?"page":undefined} className={"flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl border p-2 text-center text-sm font-bold "+(tab===t.id?"border-primary bg-primary text-primary-foreground":"border-border bg-card text-foreground")}><t.icon size={23}/>{t.label}</Link>)}
   </nav>
   {tab==="plan"?<RestaurantPlanSellerPreview sellerId={user?.id}/>:profile.isError||food.isError?<section role="alert" className="rounded-xl border border-border bg-card p-4 text-sm">Could not load restaurant settings. <button className="font-bold text-primary" onClick={()=>{void profile.refetch();void food.refetch();}}>Retry</button></section>:profile.isLoading||food.isLoading?<p role="status" className="p-4 text-sm">Loading restaurant…</p>:!eligible?<section className="rounded-xl border border-border bg-card p-5"><h2 className="font-bold">Set up restaurant services</h2><p className="mt-2 text-sm text-muted-foreground">Enable Food &amp; groceries in your approved shop profile first.</p><Link to="/seller/profile" className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground">Open shop profile</Link></section>:tab==="orders"?<DiningLiveOwner key={user!.id} sellerId={user!.id}/>:slug?<DineInSettings key={user!.id} sellerId={user!.id} shopName={shop?.shop_name||"Restaurant"} slug={slug} logo={(shop as any)?.logo_url} setupOnly/>:<p className="rounded-xl border border-border bg-card p-4 text-sm">Set up your public shop link before creating table menus.</p>}
 </main>;
}
