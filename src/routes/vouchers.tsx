import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useState } from "react";
import { ReferenceAccountEmpty } from "@/components/ReferenceAccountEmpty";
import { useAuth } from "@/hooks/use-auth";
import { formatGHC } from "@/lib/store";

export const Route = createFileRoute("/vouchers")({
  component: Vouchers,
  head: () => ({
    meta: [
      { title: "Vouchers & Coupon Codes – Kivora Ghana" },
      { name: "description", content: "Active Kivora Ghana voucher codes. Copy a code and apply it at checkout to save." },
      { property: "og:title", content: "Vouchers & Coupon Codes – Kivora Ghana" },
      { property: "og:description", content: "Active Kivora Ghana voucher codes. Copy a code and apply it at checkout to save." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function Vouchers() {
  const [tab,setTab]=useState<"active"|"inactive">("active");
  const {user,loading:authLoading}=useAuth();
  const credit=useQuery({queryKey:["account-store-credit",user?.id],enabled:!!user,queryFn:async()=>{const {data,error}=await (supabase as any).from("marketing_wallets").select("promotional_balance").eq("user_id",user!.id).maybeSingle();if(error)throw error;return Number(data?.promotional_balance??0);}});
  const { data = [], isLoading,isError,refetch } = useQuery({
    queryKey: ["public-vouchers"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("public_vouchers");
      if (error) throw error;
      return data ?? [];
    },
  });

  const copy = async (code: string) => {
    try { await navigator.clipboard.writeText(code); toast.success(`${code} copied — apply it at checkout`); }
    catch { toast.info(`Code: ${code}`); }
  };

  return (
    <main className="reference-account-screen mx-auto max-w-3xl pb-10">
      <h1 className="reference-account-screen-title bg-card px-4 py-3 text-2xl font-bold">Vouchers</h1>
      <div className="reference-account-tabs grid grid-cols-2 bg-card" role="group" aria-label="Voucher status">{(["active","inactive"] as const).map(t=><button type="button" key={t} aria-pressed={tab===t} onClick={()=>setTab(t)} className={"min-h-12 border-b-2 text-base font-medium capitalize "+(tab===t?"border-primary text-primary":"border-transparent text-muted-foreground")}>{t}</button>)}</div>
      {tab==="inactive"?<ReferenceAccountEmpty kind="voucher" title="Inactive vouchers" description="Past or used voucher history is not available in Kivora yet." action="Continue Shopping"/>:<>
      {authLoading||isLoading||(user&&credit.isPending)?<div role="status" aria-label="Loading vouchers" className="space-y-3 p-4">{[0,1].map(i=><div key={i} className="h-24 animate-pulse rounded bg-muted"/>)}</div>:isError||credit.isError?<div className="p-4 text-center"><p>Could not load your vouchers or credit.</p><button type="button" onClick={()=>{void refetch();if(user)void credit.refetch();}} className="min-h-11 text-primary">Try again</button></div>:<>
      {user&&Number(credit.data)>0&&<div className="m-3 rounded bg-card p-4"><p className="text-sm text-muted-foreground">Kivora store credit</p><p className="text-xl font-bold">{formatGHC(Number(credit.data))}</p><p className="text-xs text-muted-foreground">Available for eligible purchases at checkout.</p></div>}
      {!data.length&&!(Number(credit.data)>0)&&<ReferenceAccountEmpty kind="voucher" title={user?"You currently have no available Kivora credit or vouchers":"No public vouchers available"} description={user?"All your available Kivora credit and public coupons will be displayed here.":"Sign in to check your Kivora store credit."} action="Continue Shopping"/>}
      </>}
      <div className="space-y-3 px-3">
        {!!data.length&&<p className="pt-3 text-sm text-muted-foreground">Copy a code and apply it at checkout. Eligibility is confirmed when you order.</p>}
        {data.map((v) => (
          <div key={v.code} className="flex overflow-hidden rounded-2xl border border-border bg-card">
            <div className="flex w-24 shrink-0 flex-col items-center justify-center bg-primary p-3 text-primary-foreground">
              <span className="text-xl font-extrabold">{v.discount_type === "percent" ? `${Number(v.value)}%` : formatGHC(Number(v.value))}</span>
              <span className="text-[10px] font-bold uppercase">off</span>
            </div>
            <div className="flex-1 min-w-0 p-3">
              <p className="font-mono text-base font-bold tracking-wider">{v.code}</p>
              <p className="text-xs text-muted-foreground">
                {v.shop_name ? `On ${v.shop_name} items` : "On everything"}
                {Number(v.min_spend) > 0 ? ` · Min. spend ${formatGHC(Number(v.min_spend))}` : ""}
              </p>
              {v.expires_at && <p className="text-[11px] text-muted-foreground">Expires {new Date(v.expires_at).toLocaleDateString()}</p>}
            </div>
            <button onClick={() => copy(v.code)} className="flex items-center gap-1 px-4 text-xs font-bold text-primary" aria-label={`Copy ${v.code}`}>
              <Copy size={14} /> Copy
            </button>
          </div>
        ))}
      </div>
    </>}
    </main>
  );
}
