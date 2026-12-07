import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ShieldCheck, Store } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { PosSell, type StaffPosContext } from "@/components/pos/PosSell";

export const Route = createFileRoute("/staff-pos")({
  ssr: false,
  validateSearch: (search: Record<string,unknown>) => ({
    store: typeof search.store === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search.store) ? search.store : "",
  }),
  component: StaffPos,
  head: () => ({ meta: [{ title: "Cashier POS — Kivora" }, { name: "robots", content: "noindex, nofollow" }] }),
});

function StaffPos() {
  const { store } = Route.useSearch();
  const { user, loading } = useAuth();
  const context = useQuery({
    queryKey:["staff-pos-context",user?.id,store],
    enabled:!!user && !!store,
    retry:false,
    refetchInterval:10000,
    refetchOnWindowFocus:"always",
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("get_staff_pos_context",{_seller_id:store});
      if(error)throw error;
      const value=data as unknown as StaffPosContext;
      if(!value || value.seller_id!==store || value.role!=="cashier" || !value.membership_id)throw new Error("Store access unavailable");
      return value;
    },
  });
  if(loading)return <p role="status" className="p-6 text-sm">Checking account…</p>;
  if(!user)return <div className="p-6 space-y-3"><h1 className="font-bold">Sign in to your cashier account</h1><Link to="/login" className="text-primary font-semibold">Sign in</Link><p className="text-sm">Then open your assigned stores in the POS portal.</p></div>;
  if(!store||context.isError)return <div className="mx-auto max-w-md p-6 space-y-3"><ShieldCheck className="text-primary" size={30}/><h1 className="font-bold text-lg">POS access unavailable</h1><p className="text-sm text-muted-foreground">Your active cashier membership could not be confirmed. Ask the store owner or retry.</p><button className="min-h-11 px-4 rounded-xl border" onClick={()=>void context.refetch()} disabled={!store}>Retry access check</button><Link to="/staff-invite" className="block text-primary font-semibold">Back to assigned stores</Link></div>;
  if(!context.data)return <p role="status" className="p-6 text-sm">Checking store access…</p>;
  const staff=context.data;
  return <div className="dashboard-canvas min-h-dvh min-w-0">
    <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-card p-3">
      <Link to="/staff-invite" aria-label="Back to assigned stores" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border"><ArrowLeft size={20}/></Link>
      {staff.logo_url?<img src={staff.logo_url} alt="" className="h-10 w-10 rounded-xl object-cover"/>:<Store size={24} className="text-primary"/>}
      <div className="min-w-0 flex-1"><h1 className="truncate font-bold">{staff.shop_name}</h1><p className="truncate text-xs text-muted-foreground">{staff.employee_name} · Cashier</p></div>
      <span className="text-xs font-semibold text-primary">POS only</span>
    </header>
    <PosSell key={user.id+":"+staff.membership_id} staff={staff}/>
  </div>;
}
