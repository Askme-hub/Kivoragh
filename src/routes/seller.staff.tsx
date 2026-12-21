import { DiningTeam } from "@/components/DiningTeam";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState,useRef } from "react";
import { Users, UserPlus, Copy, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { OwnerShiftPanel } from "@/components/pos/StaffShifts";
import { StaffPerformance } from "@/components/pos/StaffPerformance";

export const Route = createFileRoute("/seller/staff")({
  component: StaffPage,
  head: () => ({ meta: [{ title: "Staff & Permissions — Kivora Seller" }, { name: "robots", content: "noindex, nofollow" }] }),
});

type Member = { id: string; employee_name: string; account_name: string | null; employee_user_id: string | null; role: string; status: string; invitation_expires_at: string; accepted_at: string | null };
type Invite = { invitation_token: string; expires_at: string; membership_id: string };
const control = "min-h-11 rounded-xl border border-border px-3 text-sm font-semibold disabled:opacity-40";
const statusLabel: Record<string, string> = { invited: "Invited", pending: "Awaiting approval", active: "Active", suspended: "Suspended", revoked: "Revoked", expired: "Expired" };

function StaffPage() {
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [invite, setInvite] = useState<Invite | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const lock=useRef(false);
  const [tab,setTab]=useState("members"),[filter,setFilter]=useState("all"),[search,setSearch]=useState("");
  const query = useQuery({
    queryKey: ["store-staff", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_store_staff");
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("Invalid staff response");
      return data as unknown as Member[];
    },
    refetchInterval: 15000,
  });
  const rows = query.data ?? [];
  const visible=rows.filter(r=>(filter==="all"||r.status===filter)&&[r.employee_name,r.account_name].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const link = invite && typeof window !== "undefined" ? (window.location.hostname==="seller.kivoragh.shop"?"https://pos.kivoragh.shop":window.location.origin) + "/staff-invite#invite=" + invite.invitation_token : "";
  const create = async () => {
    if (lock.current||busy || name.trim().length < 2 || name.trim().length > 100) return;
    lock.current=true;setBusy("create"); setFeedback(""); setInvite(null);
    try {
      const { data, error } = await supabase.rpc("create_store_staff_invite", { _employee_name: name.trim() });
      if (error) throw error;
      const value = data as unknown as Invite;
      if (!value || !/^[a-f0-9]{64}$/.test(value.invitation_token)) throw new Error("Invitation response unavailable");
      setInvite(value); setName(""); toast.success("Invitation created");
      await query.refetch();
    } catch (e: any) { setFeedback(e?.message ?? "Could not create invitation"); }
    finally { lock.current=false;setBusy(null); }
  };
  const manage = async (member: Member, action: "approve" | "suspend" | "restore" | "revoke") => {
    if (lock.current||busy) return;
    const prompt = action === "approve"
      ? "Confirm this is the intended employee. Verify their account identity with them before approving. They will receive cashier POS access."
      : action === "revoke" ? "Permanently revoke this membership? This cannot be restored from this page."
      : action === "suspend" ? "Suspend this employee's store access?" : "Restore this employee's store access?";
    if (!window.confirm(prompt)) return;
    lock.current=true;setBusy(member.id); setFeedback("");
    try {
      const { error } = await supabase.rpc("manage_store_staff_member", { _membership_id: member.id, _action: action });
      if (error) throw error;
      if (invite?.membership_id === member.id && action === "revoke") setInvite(null);
      toast.success("Membership updated"); await query.refetch();
    } catch(e: any) { setFeedback(e?.message ?? "Could not update membership"); }
    finally { lock.current=false;setBusy(null); }
  };
  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); toast.success("Private invitation copied"); }
    catch { setFeedback("Copy the invitation from the field below."); }
  };
  return (
    <div className="dashboard-canvas mx-auto max-w-5xl min-w-0 space-y-5 p-3 sm:p-6">
      <header className="rounded-3xl bg-[linear-gradient(120deg,#23163d,#482878)] p-5 text-white">
        <Users size={30} className="text-white/90" />
        <h1 className="mt-3 font-display text-2xl font-bold">Staff & Permissions</h1>
        <p className="mt-1 text-sm text-white/75">Manage retail cashiers and restaurant staff with separate permissions.</p>
        <p className="mt-3 text-xs text-white/75">Use Restaurant for waiters, kitchen staff and restaurant cashiers.</p>
      </header>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[[ "Active", "active" ], ["Awaiting approval", "pending"], ["Invited", "invited"], ["Suspended", "suspended"]].map(([label,status]) => <div key={status} className="rounded-2xl border border-border bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-bold">{query.isSuccess ? rows.filter(r=>r.status===status).length : "—"}</p></div>)}
      </div>
      <div className="flex flex-wrap gap-2">{[{id:"members",label:"Employees"},{id:"restaurant",label:"Restaurant"},{id:"performance",label:"Sales performance"},{id:"shifts",label:"Shifts & cash"}].map(t=><button key={t.id} type="button" disabled={!!busy} aria-pressed={tab===t.id} onClick={()=>{setTab(t.id);setInvite(null);}} className={"min-h-11 flex-1 rounded-lg border px-3 text-sm font-semibold "+(tab===t.id?"bg-primary text-primary-foreground border-primary":"bg-card border-border")}>{t.label}</button>)}</div>
      {tab==="restaurant"&&user&&<DiningTeam owner key={user.id} userId={user.id}/>}
      {tab==="members"&&<><section className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <h2 className="flex items-center gap-2 font-bold"><UserPlus size={20} className="text-primary"/> Invite a cashier</h2>
        <form onSubmit={e=>{e.preventDefault();void create();}} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1 text-xs font-semibold">Employee name<input value={name} onChange={e=>setName(e.target.value)} required minLength={2} maxLength={100} placeholder="Full name" className="mt-1 min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base"/></label>
          <button disabled={!!busy||name.trim().length<2} className="min-h-12 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-40">{busy==="create"?"Creating…":"Create invitation"}</button>
        </form>
        <p className="text-xs text-muted-foreground">Cashier only. The link expires in 48 hours. Share it privately; approve only after checking the employee's account.</p>
        {invite && <div className="rounded-xl border border-primary/30 bg-primary-soft p-3 space-y-2">
          <p className="font-semibold text-sm">Invitation ready — copy it now</p>
          <input aria-label="Private invitation link" readOnly value={link} onFocus={e=>e.target.select()} className="min-h-11 w-full rounded-lg border border-border bg-background px-2 text-xs"/>
          <div className="flex flex-wrap gap-2"><button type="button" className={control} onClick={()=>void copy()}><Copy size={15} className="mr-1 inline"/>Copy link</button><a className={control+" inline-flex items-center"} href={"https://wa.me/?text="+encodeURIComponent("Accept your Kivora staff invitation: "+link)} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a><button type="button" className={control} onClick={()=>setInvite(null)}>Hide link</button></div>
          <p className="text-xs text-muted-foreground">Expires {new Date(invite.expires_at).toLocaleString()}. The link cannot be retrieved later; revoke and create a fresh invitation if lost.</p>
        </div>}
      </section>
      {feedback && <p role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive break-words">{feedback}</p>}
      <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2"><h2 className="font-bold">Store employees</h2><button className={control} onClick={()=>void query.refetch()} disabled={query.isFetching}><RefreshCw size={15} className="mr-1 inline"/>Refresh</button></div>
        <div className="flex flex-wrap gap-2"><input aria-label="Search employees" placeholder="Search employee name" value={search} onChange={e=>setSearch(e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-sm"/><select aria-label="Employee status" value={filter} onChange={e=>setFilter(e.target.value)} className="min-h-11 rounded-lg border border-border bg-background px-2 text-sm"><option value="all">All statuses</option>{Object.entries(statusLabel).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
        {query.isError ? <p role="alert" className="text-sm text-destructive">Unable to load memberships. Refresh to retry.</p> : query.isPending ? <p className="text-sm text-muted-foreground">Loading staff…</p> : !visible.length ? <p className="py-5 text-center text-sm text-muted-foreground">{rows.length?"No matching employees.":"No employees yet. Create your first invitation above."}</p> : <div className="divide-y divide-border">
          {visible.map(m=><article key={m.id} className="py-4 space-y-2"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="font-bold break-words">{m.employee_name}</p><p className="text-xs text-muted-foreground capitalize">{m.role}</p></div><span className="rounded-full bg-muted px-2 py-1 text-xs font-semibold">{statusLabel[m.status]??m.status}</span></div>
          {m.employee_user_id && <div className="rounded-lg bg-muted/50 p-2 text-xs break-all"><p>Account name: {m.account_name??"Not provided"}</p><p>{m.status==="pending"?"Account ID: "+m.employee_user_id:"Account ID: •••• "+m.employee_user_id.slice(-8)}</p></div>}
          {m.status==="pending"&&<p className="text-xs text-muted-foreground">Confirm the employee's account ID in person before approving.</p>}
          {m.status==="invited"&&<p className="text-xs text-muted-foreground">Expires {new Date(m.invitation_expires_at).toLocaleString()}</p>}
          <div className="flex flex-wrap gap-2">
            {m.status==="pending"&&<button disabled={!!busy} className={control+" bg-primary text-primary-foreground"} onClick={()=>void manage(m,"approve")}>Approve</button>}
            {m.status==="active"&&<button disabled={!!busy} className={control} onClick={()=>void manage(m,"suspend")}>Suspend</button>}
            {m.status==="suspended"&&<button disabled={!!busy} className={control} onClick={()=>void manage(m,"restore")}>Restore</button>}
            {m.status!=="revoked"&&<button disabled={!!busy} className={control+" text-destructive"} onClick={()=>void manage(m,"revoke")}>Revoke</button>}
          </div></article>)}
        </div>}
      </section>
      </>}
      {tab==="performance"&&user && <StaffPerformance key={"performance:"+user.id} userId={user.id} members={rows}/>}
      {tab==="shifts"&&user && <OwnerShiftPanel key={user.id} userId={user.id}/>}
      <section className="rounded-2xl border border-border bg-card p-4"><h2 className="flex items-center gap-2 font-bold"><ShieldCheck size={20} className="text-primary"/> Cashier access</h2><p className="mt-2 text-sm text-muted-foreground">The cashier workspace is limited to sales, barcode scanning, receipts and the employee's own transactions. No store wallet, withdrawals, subscriptions, product price changes or staff management privileges are granted by a membership.</p></section>
    </div>
  );
}
