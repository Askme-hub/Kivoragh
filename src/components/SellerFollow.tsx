import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, Plus, Loader2 } from "lucide-react";
import { toast } from "sonner";

export function SellerFollow({ sellerId }: { sellerId: string }) {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  // The live migration predates regenerated database types.
  const db = supabase as any;
  const countKey = ["seller-follow-count", sellerId];
  const ownKey = ["seller-follow-own", sellerId, user?.id];
  const ownShop = user?.id === sellerId;
  const count = useQuery({
    queryKey: countKey,
    queryFn: async () => {
      const { data, error } = await db.rpc("get_seller_follower_count", { _seller_id: sellerId });
      if (error) throw error;
      const n = Number(data);
      if (data == null || !Number.isSafeInteger(n) || n < 0) throw new Error("Invalid follower count");
      return n;
    },
    staleTime: 15000,
  });
  const own = useQuery({
    queryKey: ownKey,
    enabled: !!user && !ownShop,
    queryFn: async () => {
      const { data, error } = await db.from("seller_follows").select("seller_id")
        .eq("seller_id", sellerId).eq("follower_id", user!.id).maybeSingle();
      if (error) throw error;
      return !!data;
    },
  });
  const toggle = useMutation({
    mutationFn: async (following: boolean) => {
      const { data, error } = await supabase.auth.getUser();
      if (error || !user || data.user?.id !== user.id || ownShop) throw new Error("Sign in again to continue.");
      if (following) {
        const result = await db.from("seller_follows").delete().eq("seller_id", sellerId).eq("follower_id", user.id);
        if (result.error) throw result.error;
      } else {
        const result = await db.from("seller_follows").insert({ seller_id: sellerId, follower_id: user.id });
        if (result.error && result.error.code !== "23505") throw result.error;
      }
    },
    onSettled: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: countKey }), qc.invalidateQueries({ queryKey: ownKey }), qc.invalidateQueries({queryKey:["account-followed-shops",user?.id]})]);
    },
    onError: () => toast.error("Could not update follow. Please try again."),
  });
  const following = own.data === true;
  const busy = loading || toggle.isPending || (!!user && !ownShop && own.isFetching);
  return <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
    <span aria-live="polite" className="text-sm text-muted-foreground">{count.isError ? "Follower count unavailable" : count.data === undefined ? "Loading followers…" : count.data.toLocaleString("en-GH") + (count.data === 1 ? " follower" : " followers")}</span>
    {!ownShop && <button type="button" aria-pressed={following} disabled={busy || (!!user && own.isError)}
      onClick={() => { if (!user) { void navigate({ to: "/login" }); return; } if (own.isSuccess && !busy) toggle.mutate(following); }}
      className={"inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-5 text-sm font-semibold disabled:opacity-50 " + (following ? "border border-primary text-primary" : "bg-primary text-primary-foreground")}>
      {busy ? <Loader2 size={16} className="animate-spin"/> : following ? <Check size={16}/> : <Plus size={16}/>}
      {following ? "Following" : "Follow"}
    </button>}
    {!!user && own.isError && <button type="button" onClick={()=>void own.refetch()} className="text-sm text-primary">Retry follow status</button>}
  </div>;
}
