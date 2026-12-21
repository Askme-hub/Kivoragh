import { DiningTeam } from "@/components/DiningTeam";
import { usePortal } from "@/components/PortalLanding";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Users, ShieldCheck, Copy } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const Route = createFileRoute("/staff-invite")({
  component: StaffInvite,
  head: () => ({ meta: [{ title: "My store memberships — Kivora" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" }] }),
});

type Membership = { membership_id: string; seller_id: string; shop_name: string; employee_name: string; role: string; status: string; can_access_pos: boolean };
const label: Record<string,string> = { pending:"Awaiting owner approval", active:"Active", suspended:"Suspended", revoked:"Revoked" };

function StaffInvite() {
  const portal=usePortal();
  const { user, loading } = useAuth();
  const [token,setToken] = useState<string|null>(null);
  const [invalid,setInvalid] = useState(false);
  const [busy,setBusy] = useState(false);
  const [feedback,setFeedback] = useState("");
  useEffect(()=>{
    const read=()=>{
      const hash=window.location.hash;
      const match=hash.match(/^#invite=([a-f0-9]{64})$/);
      setToken(match?.[1]??null);setInvalid(!!hash&&!match);setFeedback("");
    };
    read();window.addEventListener("hashchange",read);
    return()=>window.removeEventListener("hashchange",read);
  },[]);
  const query=useQuery({
    queryKey:["my-staff-stores",user?.id],
    enabled:!!user,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("get_my_staff_stores");
      if(error)throw error;
      if(!Array.isArray(data))throw new Error("Invalid store response");
      return data as unknown as Membership[];
    },
    refetchInterval:15000,
  });
  const accept=async()=>{
    if(!user||!token||busy)return;
    setBusy(true);setFeedback("");
    try{
      const {error}=await supabase.rpc("accept_store_staff_invite",{_token:token});
      if(error)throw error;
      window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search);
      setToken(null);setFeedback("Invitation accepted. Ask the store owner to confirm your account and approve your membership.");
      await query.refetch();
    }catch(e:any){setFeedback(e?.message??"Could not accept invitation. Check your memberships before retrying.");}
    finally{setBusy(false);}
  };
  return <div className="mx-auto max-w-xl space-y-4 px-3 py-6">
    <header className="rounded-3xl bg-[#26231f] p-5 text-white"><Users size={28} className="text-[#ffb76c]"/><h1 className="mt-3 font-display text-2xl font-bold">My store memberships</h1><p className="mt-2 text-sm text-white/75">Join a store with your own Kivora account. Never use the owner's password.</p></header>
    {loading?<p role="status" className="p-3 text-sm">Checking account…</p>:!user?<section className="rounded-2xl border border-border bg-card p-4 space-y-3"><h2 className="font-bold">Sign in to continue</h2><p className="text-sm text-muted-foreground">Sign in or create an account, then reopen the original invitation link from your employer.</p><Link to="/login" className="flex min-h-12 items-center justify-center rounded-xl bg-primary font-bold text-primary-foreground">Log in / Sign up</Link></section>:<>
      {token&&<section className="rounded-2xl border border-border bg-card p-4 space-y-3"><h2 className="font-bold">Accept cashier invitation</h2><p className="text-sm text-muted-foreground">Only accept a link received from your employer. Acceptance requires the owner's approval before store access.</p><button type="button" onClick={()=>void accept()} disabled={busy} className="min-h-12 w-full rounded-xl bg-primary font-bold text-primary-foreground disabled:opacity-40">{busy?"Accepting…":"Accept invitation"}</button></section>}
      <section className="rounded-2xl border border-border bg-card p-4 space-y-2"><h2 className="font-bold flex items-center gap-2"><ShieldCheck size={18} className="text-primary"/> Your account ID</h2><p className="text-sm text-muted-foreground">Show this ID to your employer to confirm the correct account.</p><p className="break-all rounded-lg bg-muted p-2 text-xs">{user.id}</p><button type="button" className="min-h-11 rounded-xl border border-border px-3 text-sm font-semibold" onClick={async()=>{try{await navigator.clipboard.writeText(user.id);toast.success("Account ID copied");}catch{toast.error("Select and copy your ID manually");}}}><Copy size={15} className="mr-1 inline"/>Copy ID</button></section>
      <DiningTeam key={user.id} userId={user.id}/>
      <section className="rounded-2xl border border-border bg-card p-4 space-y-3"><div className="flex justify-between items-center"><h2 className="font-bold">Assigned stores</h2><button className="min-h-11 text-sm font-semibold text-primary" onClick={()=>void query.refetch()}>Refresh</button></div>
      {query.isError?<p className="text-sm text-destructive">Could not load memberships.</p>:query.isPending?<p className="text-sm text-muted-foreground">Loading…</p>:!query.data?.length?<p className="text-sm text-muted-foreground">No store memberships yet.</p>:query.data.map(m=><article key={m.membership_id} className="rounded-xl border border-border p-3"><p className="font-bold">{m.shop_name}</p><p className="text-xs capitalize text-muted-foreground">{m.role} · {label[m.status]??m.status}</p>{m.status==="active"&&(m.can_access_pos?<Link to="/staff-pos" search={{store:m.seller_id}} className="mt-3 flex min-h-12 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground">Open cashier POS</Link>:<p className="mt-2 text-xs text-muted-foreground">Store access is currently unavailable.</p>)}</article>)}
      </section>
    </>}
    {invalid&&<p role="alert" className="text-sm text-destructive">Invalid invitation link. Ask the owner for a new link.</p>}
    {feedback&&<p role="status" className="rounded-xl border border-border bg-card p-3 text-sm break-words">{feedback}</p>}
    {portal?<Link to="/portal" className="block min-h-11 text-center text-sm font-semibold text-primary">Portal home</Link>:<Link to="/account" className="block min-h-11 text-center text-sm font-semibold text-primary">Back to my account</Link>}
  </div>;
}
