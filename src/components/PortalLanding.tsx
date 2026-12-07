import { useSyncExternalStore, useState } from "react";
import { PortalInstallButton } from "@/components/PortalInstallButton";
import { Link } from "@tanstack/react-router";
import { Store, ShieldCheck, ScanBarcode, PackageCheck, LogOut } from "lucide-react";
import { useAuth, useIsAdmin } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { MARKETPLACE_ORIGIN, portalForHost, type Portal } from "@/lib/portal-domains";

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
  return <section className="mx-auto flex min-h-[75dvh] w-full max-w-md flex-col justify-center gap-5 px-5 py-10">
    <div className="rounded-2xl border border-border bg-card p-6 shadow-sm space-y-4">
      <div className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary"><Icon size={28}/></div>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Kivora Ghana · Business workspace</p>
      <h1 className="font-display text-2xl font-bold">{portal.name}</h1>
      <p className="text-sm text-muted-foreground">{portal.description}</p>
      {portal.kind==="pickup"?<p role="status" className="rounded-lg bg-muted p-3 text-sm">Coming soon. Station onboarding and parcel management are not available yet.</p>
      :loading?<p role="status" className="text-sm">Checking your account…</p>
      :!user?<><p className="text-sm">Sign in with your existing Kivora account. This portal has its own browser session.</p><Link to="/login" className={button}>Sign in</Link></>
      :<>
        {portal.kind==="admin"?(admin.isPending?<p role="status" className="text-sm">Checking admin access…</p>:admin.isError?<button type="button" onClick={()=>void admin.refetch()} className="text-primary font-semibold">Retry access check</button>:admin.data===true?<Link to="/admin" className={button}>Open admin dashboard</Link>:<p role="alert" className="rounded-lg bg-muted p-3 text-sm">This account does not have administrator access.</p>)
        :portal.kind==="seller"?<Link to="/seller" className={button}>Open seller center</Link>
        :<><Link to="/staff-invite" className={button}>My assigned stores</Link><Link to="/seller/pos" className="flex min-h-12 items-center justify-center rounded-xl border border-border text-sm font-semibold">Store owner POS</Link></>}
        <button disabled={busy} type="button" onClick={()=>void signOut()} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-muted-foreground"><LogOut size={16}/>{busy?"Signing out…":"Sign out of this portal"}</button>
        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      </>}
    </div>
    <PortalInstallButton portal={portal}/>
    <a href={MARKETPLACE_ORIGIN} className="text-center text-sm font-semibold text-primary">Back to Kivora marketplace</a>
  </section>;
}
