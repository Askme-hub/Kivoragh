import { PickupOnboarding } from "@/components/pickup/PickupOnboarding";
import { useSyncExternalStore, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Store, ShieldCheck, ScanBarcode, PackageCheck, LogOut } from "lucide-react";
import { useAuth, useIsAdmin } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { portalForHost, type Portal } from "@/lib/portal-domains";

const subscribe = () => () => {};
export function usePortal() {
  return useSyncExternalStore(subscribe, () => portalForHost(window.location.hostname), () => null);
}

export function PortalLanding({ portal }: { portal: Portal }) {
  const {user,loading}=useAuth();
  const admin=useIsAdmin(portal.kind==="admin"?user:null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const Icon=portal.kind==="seller"?Store:portal.kind==="admin"?ShieldCheck:portal.kind==="pos"?ScanBarcode:PackageCheck;
  const button="flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground";
  async function signOut(){
    setBusy(true);setError("");
    try{const result=await supabase.auth.signOut({scope:"local"});if(result.error)throw result.error;}
    catch{setError("Could not sign out. Please retry.");}
    finally{setBusy(false);}
  }
  if(portal.kind==="pickup" && user && !loading) return <PickupOnboarding userId={user.id}/>;
  return <section className="mx-auto flex min-h-[75dvh] w-full max-w-md flex-col justify-center gap-5 px-5 py-10">
    <div className="rounded-2xl border border-border bg-card p-6 shadow-sm space-y-4">
      <div className="flex items-center gap-3"><img src={`/portal-brand/${portal.kind}-192-v2.png`} alt="" className="size-14 rounded-2xl"/><Icon size={25} className="text-primary"/></div>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Kivora Ghana · Business workspace</p>
      <h1 className="font-display text-2xl font-bold">{portal.name}</h1>
      <p className="text-sm text-muted-foreground">{portal.description}</p>
      {loading?<p role="status" className="text-sm">Checking your account…</p>
      :!user?<><p className="text-sm">Sign in with your existing Kivora account. This portal has its own browser session.</p><Link to="/login" className={button}>Sign in</Link>{portal.kind==="pickup"&&<p className="text-xs text-muted-foreground">Joining a station team? Sign in or create your own account, then reopen the invitation link sent by your employer.</p>}</>
      :<>
        {portal.kind==="admin"?(admin.isPending?<p role="status" className="text-sm">Checking admin access…</p>:admin.isError?<button type="button" onClick={()=>void admin.refetch()} className="text-primary font-semibold">Retry access check</button>:admin.data===true?<Link to="/admin" className={button}>Open admin dashboard</Link>:<p role="alert" className="rounded-lg bg-muted p-3 text-sm">This account does not have administrator access.</p>)
        :portal.kind==="seller"?<Link to="/seller" className={button}>Open seller center</Link>
        :portal.kind==="pickup"?<p className="text-sm">Open your pickup workspace after signing in.</p>:<><Link to="/staff-invite" className={button}>My assigned stores</Link><Link to="/seller/pos" className="flex min-h-12 items-center justify-center rounded-xl border border-border text-sm font-semibold">Store owner POS</Link></>}
        <button disabled={busy} type="button" onClick={()=>void signOut()} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-muted-foreground"><LogOut size={16}/>{busy?"Signing out…":"Sign out of this portal"}</button>
        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      </>}
    </div>

  </section>;
}
