import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, useRef } from "react";
import { toast } from "sonner";
import { Wallet, ArrowDownToLine, Clock, TrendingUp, Plus, Trash2, CreditCard, ShieldCheck, Eye, EyeOff, RefreshCw, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
const formatGHC = (value: number) => `GH₵ ${Number(value).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
import { requestWithdrawal } from "@/lib/wallet.functions";
import {
  usePayoutAccounts,
  useSavePayoutAccount,
  useDeletePayoutAccount,
} from "@/lib/payout-accounts";

export const Route = createFileRoute("/seller/wallet")({
  component: SellerWallet,
  head: () => ({ meta: [{ title: "Wallet — Kivora Seller" }] }),
});

const METHODS = ["Mobile Money", "Bank Transfer"];
const MOMO_NETWORKS = ["MTN Mobile Money", "Telecel Cash", "AT Money"];
/** Valid Ghana mobile number: 0XXXXXXXXX or 233XXXXXXXXX with a known network prefix. */
function validMomo(n: string) {
  const d = n.replace(/\D/g, "");
  const local = d.startsWith("233") ? "0" + d.slice(3) : d;
  return /^0(?:20|23|24|25|26|27|28|29|50|53|54|55|56|57|59)\d{7}$/.test(local);
}

function SellerWallet() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const submit = useServerFn(requestWithdrawal);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<string | null>(null);
  const [showBalance, setShowBalance] = useState(true);
  const withdrawalLock=useRef(false),accountLock=useRef(false);
  const [uncertain,setUncertain]=useState(false),[refreshing,setRefreshing]=useState(false);
  const [tab,setTab]=useState<"withdrawals"|"transactions">("withdrawals");
  const [historySearch,setHistorySearch]=useState(""),[historyFilter,setHistoryFilter]=useState("all"),[page,setPage]=useState(0);

  // Add-account form
  const [showForm, setShowForm] = useState(false);
  const [method, setMethod] = useState(METHODS[0]);
  const [accountName, setAccountName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [provider, setProvider] = useState("");
  const [makeDefault, setMakeDefault] = useState(true);

  const accountsQuery=usePayoutAccounts();
  const accounts=accountsQuery.data??[];
  const saveAccount = useSavePayoutAccount();
  const deleteAccount = useDeletePayoutAccount();

  const { data: wallet, isPending: walletLoading, isError: walletError, refetch: retryWallet } = useQuery({
    queryKey: ["seller-wallet", user?.id],
    enabled: !!user,
    queryFn: async () => {
      // Move any sales whose 48h escrow has passed into the available balance
      const release=await supabase.rpc("release_seller_escrow", { _seller_id: user!.id });
      if(release.error)throw release.error;
      const { data, error } = await supabase
        .from("seller_wallets")
        .select("*")
        .eq("user_id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const txQuery = useQuery({
    queryKey: ["seller-txns", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data,error } = await supabase
        .from("transactions")
        .select("*")
        .eq("seller_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if(error)throw error;
      return data ?? [];
    },
  });

  const withdrawalQuery = useQuery({
    queryKey: ["seller-withdrawals", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data,error } = await supabase
        .from("withdrawal_requests")
        .select("*")
        .eq("seller_id", user!.id)
        .order("created_at", { ascending: false }).limit(100);
      if(error)throw error;
      return data ?? [];
    },
  });

  useEffect(()=>{
    if(!accountsQuery.isSuccess)return;
    if(accounts.length===0){setSelectedAccount(null);return;}
    if(!accounts.some(a=>a.id===selectedAccount))setSelectedAccount((accounts.find(a=>a.is_default)??accounts[0]).id);
  },[accounts,selectedAccount,accountsQuery.isSuccess]);
  const txns=txQuery.data??[],requests=withdrawalQuery.data??[];
  const destination=accounts.find(a=>a.id===selectedAccount);
  const balance=Number(wallet?.balance??0);
  const ready=!!wallet&&!walletLoading&&!walletError&&Number.isFinite(balance)&&accountsQuery.isSuccess&&!accountsQuery.isFetching&&!refreshing;
  const displayAmount=(value:number|null|undefined)=>!showBalance?"GH₵ ••••••":walletLoading?"Loading…":walletError||!wallet||value==null||!Number.isFinite(Number(value))?"Unavailable":formatGHC(Number(value));
  const mask=(value:string)=>"•••• "+value.slice(-4);
  const amountValue=Number(amount);
  const validAmount=Number.isFinite(amountValue)&&amountValue>=1&&amountValue<=Math.min(balance,10000000)&&Math.abs(amountValue*100-Math.round(amountValue*100))<0.000001;
  const matches=(v:string)=>v.toLowerCase().includes(historySearch.trim().toLowerCase());
  const visibleRequests=requests.filter(r=>(historyFilter==="all"||r.status===historyFilter)&&matches([r.id,r.method,r.status,r.amount].join(" ")));
  const visibleTxns=txns.filter(t=>(historyFilter==="all"||(historyFilter==="credit"?Number(t.amount)>=0:Number(t.amount)<0))&&matches([t.description,t.type,t.amount].join(" ")));
  const count=tab==="withdrawals"?visibleRequests.length:visibleTxns.length;
  const currentPage=Math.min(page,Math.max(0,Math.ceil(count/10)-1));
  async function refreshAll(){
    if(refreshing)return;setRefreshing(true);
    try{await Promise.all([retryWallet(),accountsQuery.refetch(),withdrawalQuery.refetch(),txQuery.refetch()]);}
    finally{setRefreshing(false);}
  }
  if(!user)return <div className="p-6 text-sm">Please log in.</div>;

  const addAccount = async () => {
    if(accountLock.current||withdrawalLock.current||!accountsQuery.isSuccess)return;
    if (accountName.trim().length < 2) return toast.error("Enter the account holder name");
    if (accountName.trim().split(/\s+/).length < 2) return toast.error("Enter the full registered name (first and last)");
    if (method === "Mobile Money") {
      if (!MOMO_NETWORKS.includes(provider)) return toast.error("Choose the MoMo network");
      if (!validMomo(accountNumber)) return toast.error("Enter a valid Ghana mobile number e.g. 024XXXXXXX");
    } else if (accountNumber.trim().length < 6) return toast.error("Enter a valid bank account number");
    if (method === "Bank Transfer" && provider.trim().length < 2) return toast.error("Enter the bank name");
    accountLock.current=true;
    try {
      const saved = await saveAccount.mutateAsync({
        method,
        account_name: accountName.trim(),
        account_number: accountNumber.trim(),
        provider: provider.trim() || null,
        is_default: makeDefault || accounts.length === 0,
      });
      setSelectedAccount(saved.id);
      setAccountName("");
      setAccountNumber("");
      setProvider("");
      setShowForm(false);
      toast.success("Payout account saved");
    } catch (e: any) {
      toast.error(e?.message ?? "Could not save account");
    }finally{accountLock.current=false;}
  };

  const handleSubmit=async(e:React.FormEvent)=>{
    e.preventDefault();
    if(withdrawalLock.current||accountLock.current||uncertain||!ready||!destination||!validAmount||saveAccount.isPending||deleteAccount.isPending)return;
    if(!confirm("Request "+formatGHC(amountValue)+" to "+destination.account_name+" ("+destination.method+" · "+mask(destination.account_number)+")? Kivora will reserve the amount for manual review."))return;
    withdrawalLock.current=true;setBusy(true);
    try{
      await submit({data:{amount:amountValue,payout_account_id:destination.id}});
      setAmount("");
      toast.success("Withdrawal request submitted",{description:"Funds reserved for manual payout review."});
      await Promise.all([qc.invalidateQueries({queryKey:["seller-wallet",user.id]}),qc.invalidateQueries({queryKey:["seller-withdrawals",user.id]}),qc.invalidateQueries({queryKey:["seller-txns",user.id]}),qc.invalidateQueries({queryKey:["seller-dashboard-wallet",user.id]})]);
      setTab("withdrawals");setHistoryFilter("all");setHistorySearch("");setPage(0);
    }catch{
      setUncertain(true);
      toast.error("Request not confirmed. Check withdrawal history before submitting again.");
      await refreshAll();
    }finally{withdrawalLock.current=false;setBusy(false);}
  };

  return (
    <div className="dashboard-canvas mx-auto w-full min-w-0 max-w-7xl space-y-4 px-3 pb-10 pt-4 sm:px-5 md:pt-6">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">Seller finances</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">My wallet</h1>
          <p className="mt-1 text-sm text-muted-foreground">A clear view of your earnings, available funds and payout activity.</p>
        </div>
        <button type="button" disabled={refreshing||busy} onClick={refreshAll} className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-xl border border-border bg-card px-3 text-sm font-semibold"><RefreshCw size={16} className={refreshing?"animate-spin":""}/>{refreshing?"Refreshing…":"Refresh wallet"}</button>
      </header>

      {balance < 0 && (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p className="font-bold text-destructive">Outstanding Pay on Delivery commission: {formatGHC(Math.abs(balance))}</p>
          <p className="mt-1 text-muted-foreground">For Pay on Delivery orders you collect the cash, so Kivora's commission is charged to your wallet. It will be cleared automatically from your next online sales. Withdrawals are paused until your balance is positive.</p>
        </div>
      )}

      <section className="relative isolate overflow-hidden rounded-3xl bg-[linear-gradient(120deg,#23163d,#482878)] p-4 text-white sm:p-6">
        <div className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full bg-primary-foreground/10" />
        <div className="pointer-events-none absolute -bottom-24 right-28 h-44 w-44 rounded-full bg-primary-foreground/10" />
        <div className="relative grid gap-6 md:grid-cols-[1fr_auto] md:items-end">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white/80"><Wallet size={17} /> Available to withdraw <button type="button" onClick={() => setShowBalance((v) => !v)} aria-label={showBalance ? "Hide balance" : "Show balance"} className="rounded-md p-1.5 transition hover:bg-white/10">{showBalance ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>
            <p className="mt-2 break-words font-display text-3xl font-bold tracking-tight sm:text-4xl">{showBalance ? displayAmount(balance) : "GHS ••••••"}</p>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-white/75">Cleared earnings are ready to request. Recent sales may remain in the 48-hour security escrow before becoming available.</p>
          </div>
          <button
            type="button"
            onClick={() => document.getElementById("wallet-withdraw")?.scrollIntoView({ behavior: "smooth", block: "center" })}
            disabled={!ready || balance <= 0}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-[#392263] shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowDownToLine size={17} /> Withdraw funds
          </button>
        </div>
      </section>

      {!walletLoading&&!walletError&&!wallet&&<p role="status" className="rounded-xl border border-border bg-card p-3 text-sm">Wallet record unavailable. Contact support if this persists.</p>}
      {walletError && <div role="alert" className="rounded-xl border border-border bg-card p-3 text-sm">Unable to load wallet balance. <button type="button" onClick={()=>retryWallet()} className="min-h-11 font-semibold text-primary">Retry</button></div>}
      <section className="grid min-w-0 grid-cols-2 gap-2 xl:grid-cols-4">
        <StatCard label="In escrow · 48h" value={displayAmount((wallet as any)?.escrow)} icon={Clock} color="text-info-ink" />
        <StatCard label="Withdrawal pending" value={displayAmount(wallet?.pending)} icon={Clock} color="text-warning-ink" />
        <StatCard label="Total earned" value={displayAmount(wallet?.total_earned)} icon={TrendingUp} color="text-primary" />
        <StatCard label="Total withdrawn" value={displayAmount(wallet?.total_withdrawn)} icon={ArrowDownToLine} color="text-muted-foreground" />
      </section>

      <section className="grid gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:grid-cols-3 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><ShieldCheck size={17} /></span>
          <div><p className="text-sm font-bold">1. Submit securely</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Your requested amount is reserved from your available balance.</p></div>
        </div>
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-info/10 text-info-ink"><Clock size={17} /></span>
          <div><p className="text-sm font-bold">2. Kivora reviews</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Our team checks the request and arranges the payout to your saved account.</p></div>
        </div>
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-success/10 text-success-ink"><ArrowDownToLine size={17} /></span>
          <div><p className="text-sm font-bold">3. Track completion</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Your wallet history updates when the payout is marked as paid.</p></div>
        </div>
      </section>

      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(280px,0.9fr)] xl:items-start">
        <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-3 sm:px-5">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><CreditCard size={19} /></span>
              <div>
                <h2 className="text-sm font-bold">Payout accounts</h2>
                <p className="text-xs text-muted-foreground">Your saved Mobile Money and bank destinations</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowForm((s) => !s)}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-bold transition hover:bg-muted"
            >
              <Plus size={14} /> {showForm ? "Close" : "Add account"}
            </button>
          </div>

          {accountsQuery.isPending&&<p className="p-4 text-sm text-muted-foreground">Loading payout accounts…</p>}
          {accountsQuery.isError&&<p role="alert" className="p-4 text-sm">Unable to load payout accounts. <button type="button" onClick={()=>accountsQuery.refetch()} className="text-primary">Retry</button></p>}
          {accountsQuery.isSuccess&&accounts.length > 0 && (
            <div className="space-y-2 p-4 sm:p-5">
              {accounts.map((a) => {
                const active = selectedAccount === a.id;
                return (
                  <div key={a.id} className={`rounded-xl border p-3 transition ${active ? "border-primary bg-primary/5 ring-1 ring-primary/15" : "border-border hover:bg-muted/30"}`}>
                    <div className="flex items-start gap-3">
                      <button type="button" disabled={busy} onClick={() => setSelectedAccount(a.id)} aria-label={`Select ${a.method} payout account`} className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 border-primary">
                        {active && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}
                      </button>
                      <button type="button" disabled={busy} onClick={() => setSelectedAccount(a.id)} className="min-w-0 flex-1 text-left">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold">{a.account_name}</span>
                          {a.is_default && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase text-primary">Default</span>}
                          {active && <span className="rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-bold text-success-ink">Selected</span>}
                        </span>
                        <span className="mt-1 block break-words text-xs text-muted-foreground">{a.method}{a.provider ? ` · ${a.provider}` : ""} · {mask(a.account_number)}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy||deleteAccount.isPending||saveAccount.isPending}
                        aria-label="Remove payout account"
                        onClick={() => {
                          if (confirm("Remove this payout account?")) {
                            deleteAccount.mutate(a.id, {
                              onSuccess: () => { if (selectedAccount === a.id) setSelectedAccount(null); },
                            });
                          }
                        }}
                        className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {accountsQuery.isSuccess&&(showForm || accounts.length === 0) && (
            <div className="space-y-3 border-t border-border bg-muted/20 p-4 sm:p-5">
              <div>
                <h3 className="text-sm font-bold">{accounts.length ? "Add another account" : "Add your payout account"}</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">Use the exact name registered with your bank or MoMo provider.</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 text-xs font-semibold text-muted-foreground">
                  Payout method
                  <select value={method} onChange={(e) => { setMethod(e.target.value); setProvider(""); }} className="min-h-12 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base font-medium text-foreground outline-none focus:border-primary">
                    {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
                <label className="space-y-1.5 text-xs font-semibold text-muted-foreground">
                  Account holder name
                  <input value={accountName} onChange={(e) => setAccountName(e.target.value)} className="min-h-12 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base font-medium text-foreground outline-none focus:border-primary" placeholder="Full registered name" />
                </label>
                <label className="space-y-1.5 text-xs font-semibold text-muted-foreground">
                  {method === "Mobile Money" ? "MoMo number" : "Bank account number"}
                  <input
                    type={method === "Mobile Money" ? "tel" : "text"}
                    inputMode={method === "Mobile Money" ? "tel" : "text"}
                    autoComplete={method === "Mobile Money" ? "tel-national" : "off"}
                    maxLength={method === "Mobile Money" ? 14 : 40}
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value.replace(/[^0-9+ ]/g, ""))}
                    className="min-h-12 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base font-medium text-foreground outline-none focus:border-primary"
                    placeholder={method === "Mobile Money" ? "025XXXXXXX or +23325XXXXXXX" : "Account number"}
                  />
                  {method === "Mobile Money" && <p className="text-[11px] leading-relaxed text-muted-foreground">Enter your 10-digit Ghana number starting with 0, or use the +233 country code. Example: 025XXXXXXX.</p>}
                </label>
                <label className="space-y-1.5 text-xs font-semibold text-muted-foreground">
                  {method === "Mobile Money" ? "Mobile network" : "Bank name"}
                  {method === "Mobile Money" ? (
                    <select value={provider} onChange={(e) => setProvider(e.target.value)} className="min-h-12 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base font-medium text-foreground outline-none focus:border-primary">
                      <option value="">Select network</option>
                      {MOMO_NETWORKS.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  ) : (
                    <input value={provider} onChange={(e) => setProvider(e.target.value)} className="min-h-12 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base font-medium text-foreground outline-none focus:border-primary" placeholder="e.g. GCB Bank" />
                  )}
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} className="h-4 w-4 accent-primary" />
                Set as my default payout account
              </label>
              <button type="button" onClick={addAccount} disabled={saveAccount.isPending||busy||deleteAccount.isPending} className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-60 sm:w-auto">
                {saveAccount.isPending ? "Saving account…" : "Save payout account"}
              </button>
            </div>
          )}
        </section>

        <section id="wallet-withdraw" className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-success/10 text-success-ink"><ArrowDownToLine size={19} /></span>
            <div>
              <h2 className="text-sm font-bold">Request a withdrawal</h2>
              <p className="text-xs text-muted-foreground">Send cleared earnings to your account</p>
            </div>
          </div>
          {!accountsQuery.isSuccess?<p className="mt-4 text-sm text-muted-foreground">Payout accounts must be verified before requesting a withdrawal.</p>:accounts.length === 0 ? (
            <p className="mt-4 rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">Add a payout account first to request a withdrawal.</p>
          ) : (
            <form onSubmit={handleSubmit} className="mt-4 space-y-3">
              <div className="rounded-xl bg-muted/50 p-3">
                <p className="text-xs font-semibold text-muted-foreground">Available balance</p>
                <p className="mt-1 text-xl font-extrabold">{showBalance ? displayAmount(balance) : "GHS ••••••"}</p>
              </div>
              {destination&&<div className="rounded-xl border border-border p-3 text-sm"><p className="text-xs text-muted-foreground">Selected destination</p><p className="font-semibold break-words">{destination.account_name}</p><p className="text-xs">{destination.method} · {destination.provider??""} · {mask(destination.account_number)}</p></div>}
              <label className="block space-y-1.5 text-xs font-semibold text-muted-foreground">
                Withdrawal amount (GHS)
                <input type="number" min="1" max={Math.max(0,Math.min(balance,10000000))} step="0.01" disabled={busy||uncertain||!ready} value={amount} onChange={(e) => setAmount(e.target.value)} className="h-12 w-full rounded-xl border border-border bg-background px-3 text-lg font-bold text-foreground outline-none focus:border-primary" placeholder="0.00" />
              </label>
              <div className="flex flex-wrap gap-2">{[25,50,100].map(p=><button type="button" key={p} disabled={!ready||busy||uncertain||balance<1} onClick={()=>setAmount((Math.floor(Math.min(balance,10000000)*p)/100).toFixed(2))} className="min-h-11 flex-1 rounded-lg border border-border text-xs font-semibold">{p===100?"All available":p+"%"}</button>)}</div>
              {uncertain&&<div role="alert" className="rounded-lg border border-border p-3 text-xs">A previous request was not confirmed. Check withdrawal history and wallet balance. Do not submit again unless you have confirmed it was not created.<button type="button" disabled={refreshing||!withdrawalQuery.isSuccess||!ready} onClick={()=>{if(confirm("I checked my history and confirmed the previous request was not created."))setUncertain(false);}} className="block min-h-11 font-semibold text-primary">Acknowledge and unlock</button></div>}
              <p className="text-xs leading-relaxed text-muted-foreground">After you submit, Kivora reviews your request and processes the payment to your selected account. You can follow every status update below.</p>
              <button type="submit" disabled={busy||uncertain||!ready||!validAmount||!destination||saveAccount.isPending||deleteAccount.isPending} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">
                {busy ? "Submitting request…" : "Request withdrawal"}
              </button>
            </form>
          )}
        </section>
      </div>

      <div className="space-y-3"><div className="flex flex-wrap gap-2 rounded-xl border border-border bg-card p-2">{(["withdrawals","transactions"] as const).map(t=><button type="button" key={t} aria-pressed={tab===t} onClick={()=>{setTab(t);setHistoryFilter("all");setHistorySearch("");setPage(0);}} className={"min-h-11 flex-1 rounded-lg px-3 text-sm font-semibold "+(tab===t?"bg-primary text-primary-foreground":"bg-muted text-muted-foreground")}>{t==="withdrawals"?"Withdrawals":"Transactions"}</button>)}</div><div className="flex flex-wrap gap-2"><label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-card px-3"><Search size={16}/><input aria-label="Search finance history" placeholder="Search history" value={historySearch} onChange={e=>{setHistorySearch(e.target.value);setPage(0);}} className="min-h-11 w-full min-w-0 bg-transparent text-sm"/></label><select aria-label="Filter history" value={historyFilter} onChange={e=>{setHistoryFilter(e.target.value);setPage(0);}} className="min-h-11 rounded-lg border border-border bg-card px-3 text-sm"><option value="all">All</option>{(tab==="withdrawals"?["pending","approved","paid","rejected"]:["credit","debit"]).map(v=><option key={v} value={v}>{v}</option>)}</select></div></div>
      {tab==="withdrawals"&&<section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="border-b border-border px-4 py-4 sm:px-5">
          <h2 className="text-sm font-bold">Withdrawal requests</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Every request has a clear status and payment record.</p>
        </div>
        {withdrawalQuery.isPending?<p className="p-4 text-sm">Loading requests…</p>:withdrawalQuery.isError?<p role="alert" className="p-4 text-sm">Unable to load requests. <button type="button" className="text-primary" onClick={()=>withdrawalQuery.refetch()}>Retry</button></p>:visibleRequests.length ? (
          <div className="divide-y divide-border">
            {visibleRequests.slice(currentPage*10,(currentPage+1)*10).map((r) => (
              <div key={r.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-5">
                <div className="min-w-0">
                  <p className="font-bold">{showBalance?formatGHC(Number(r.amount)):"GH₵ ••••"}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{r.method} · {new Date(r.created_at).toLocaleDateString()}</p>
                  {r.payout_provider === "moolre" && r.payout_status && r.payout_status !== "not_started" && (
                    <p className="mt-1 text-xs font-semibold text-primary">
                      Moolre payout: {String(r.payout_status).replaceAll("_", " ")}
                    </p>
                  )}
                  {r.payout_last_error && <p className="mt-1 text-xs text-destructive">Payout needs review. Contact support.</p>}
                  {r.admin_note && <p className="mt-1 text-xs text-muted-foreground">Note: {r.admin_note}</p>}
                </div>
                <StatusBadge status={r.status} />
              </div>
            ))}
          </div>
        ) : <p className="px-4 py-8 text-center text-sm text-muted-foreground">No matching withdrawal requests.</p>}
        <p className="px-4 pb-3 text-xs text-muted-foreground">Latest 100 requests only.</p>
      </section>}

      {tab==="transactions"&&<section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="border-b border-border px-4 py-4 sm:px-5">
          <h2 className="text-sm font-bold">Transaction history</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">A transparent record of every wallet credit and debit.</p>
        </div>
        {txQuery.isPending?<p className="p-4 text-sm">Loading transactions…</p>:txQuery.isError?<p role="alert" className="p-4 text-sm">Unable to load transactions. <button type="button" className="text-primary" onClick={()=>txQuery.refetch()}>Retry</button></p>:visibleTxns.length ? (
          <div className="divide-y divide-border">
            {visibleTxns.slice(currentPage*10,(currentPage+1)*10).map((t) => (
              <div key={t.id} className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-3 sm:px-5">
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${Number(t.amount) >= 0 ? "bg-success/10 text-success-ink" : "bg-muted text-muted-foreground"}`}>
                  {Number(t.amount) >= 0 ? <TrendingUp size={16} /> : <ArrowDownToLine size={16} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold">{t.description ?? t.type}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{new Date(t.created_at).toLocaleString()}</p>
                </div>
                <span className={`shrink-0 text-sm font-extrabold tabular-nums ${Number(t.amount) >= 0 ? "text-success-ink" : "text-foreground"}`}>
                  {showBalance?(Number(t.amount)>=0?"+":"")+formatGHC(Number(t.amount)):"GH₵ ••••"}
                </span>
              </div>
            ))}
          </div>
        ) : <p className="px-4 py-8 text-center text-sm text-muted-foreground">No matching transactions.</p>}
        <p className="px-4 pb-3 text-xs text-muted-foreground">Latest 50 transactions only.</p>
      </section>}
      {count>0&&<div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span>{currentPage*10+1}–{Math.min(count,(currentPage+1)*10)} of {count} loaded records</span><div className="flex gap-2"><button type="button" className="min-h-11 rounded-lg border border-border bg-card px-3 disabled:opacity-40" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>Previous</button><button type="button" className="min-h-11 rounded-lg border border-border bg-card px-3 disabled:opacity-40" disabled={(currentPage+1)*10>=count} onClick={()=>setPage(currentPage+1)}>Next</button></div></div>}
    </div>
  );
}

function StatCard({ label, value, icon: Icon, color }: { label: string; value: string; icon: any; color: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-border bg-card p-3">
      <Icon size={18} className={color} />
      <p className="mt-1 break-words text-base font-bold sm:text-lg">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    pending: "bg-warning-soft text-warning-ink",
    approved: "bg-info-soft text-info-ink",
    paid: "bg-success-soft text-success-ink",
    rejected: "bg-danger-soft text-danger-ink",
  };
  return (
    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${map[status] ?? "bg-muted text-muted-foreground"}`}>
      {status}
    </span>
  );
}
