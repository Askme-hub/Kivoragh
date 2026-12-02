import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowDownToLine } from "lucide-react";
import { formatGHC } from "@/lib/store";
import { getAllWithdrawals, decideWithdrawal, refreshMoolreWithdrawal, cancelUnsubmittedMoolreWithdrawal } from "@/lib/wallet.functions";

export const Route = createFileRoute("/admin/withdrawals")({
  component: AdminWithdrawals,
  head: () => ({ meta: [{ title: "Withdrawals – Kivora Admin" }] }),
});

const FILTERS = ["all", "pending", "approved", "paid", "rejected"] as const;

function AdminWithdrawals() {
  const qc = useQueryClient();
  const fetchAll = useServerFn(getAllWithdrawals);
  const decide = useServerFn(decideWithdrawal);
  const refreshPayout = useServerFn(refreshMoolreWithdrawal);
  const cancelPayout = useServerFn(cancelUnsubmittedMoolreWithdrawal);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("pending");
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data: requests, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-withdrawals"],
    queryFn: () => fetchAll(),
  });

  const act = async (id: string, status: "approved" | "rejected" | "paid") => {
    if (busyId) return;
    if (status === "paid" && !confirm("Have you successfully sent the money to the seller's saved payout account? Only mark this request as paid after the transfer is complete.")) return;
    if (status === "rejected" && !confirm("Reject this withdrawal request and return the reserved funds to the seller?")) return;
    setBusyId(id);
    try {
      await decide({ data: { id, status } });
      toast.success(`Marked as ${status}`);
      qc.invalidateQueries({ queryKey: ["admin-withdrawals"] });
    } catch (err: any) {
      toast.error(err?.message ?? "Action failed");
    } finally {
      setBusyId(null);
    }
  };

  const checkMoolre = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    try {
      const result = await refreshPayout({ data: { id } });
      toast.success(`Moolre status: ${String(result.payoutStatus).replaceAll("_", " ")}`);
      await qc.invalidateQueries({ queryKey: ["admin-withdrawals"] });
    } catch (err: any) {
      toast.error(err?.message ?? "Could not check Moolre status");
    } finally {
      setBusyId(null);
    }
  };

  const cancelMoolre = async (id: string) => {
    if (busyId) return;
    if (!confirm("Cancel this payout and return the reserved money to the seller? This is allowed only when no transfer was submitted to Moolre.")) return;
    setBusyId(id);
    try {
      await cancelPayout({ data: { id } });
      toast.success("Withdrawal cancelled and funds returned");
      await qc.invalidateQueries({ queryKey: ["admin-withdrawals"] });
    } catch (err: any) {
      toast.error(err?.message ?? "Could not cancel this payout");
    } finally {
      setBusyId(null);
    }
  };

  const shown = (requests ?? []).filter((r) => filter === "all" || r.status === filter);

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4 p-3 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="font-bold text-lg flex items-center gap-2"><ArrowDownToLine size={20} /> Withdrawal Requests</h1><p className="mt-1 text-xs text-muted-foreground">Review requests and record manual payouts after payment is confirmed.</p></div>

      </div>

      <div className="flex gap-2 overflow-x-auto">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold capitalize whitespace-nowrap ${
              filter === f ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : isError ? (
        <div role="alert" className="rounded-xl border border-border bg-card p-4 text-sm">Unable to verify withdrawal records. <button type="button" onClick={() => refetch()} className="min-h-11 font-semibold text-primary">Retry</button></div>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">No {filter === "all" ? "" : filter} requests.</p>
      ) : (
        <div className="space-y-3">
          {shown.map((r) => (
            <div key={r.id} className="bg-card border border-border rounded-xl p-4">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-lg">{formatGHC(Number(r.amount))}</p>
                  <p className="text-sm font-medium">{r.shop_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {r.method} · {new Date(r.created_at).toLocaleString()}
                  </p>
                </div>
                <StatusBadge status={r.status} />
              </div>
              <div className="mt-2 space-y-1 break-words text-xs text-muted-foreground">
                <p>Account: {r.account_details ?? "—"}</p>
                {r.shop_phone && <p>Phone: {r.shop_phone}</p>}
                {r.admin_note && <p>Note: {r.admin_note}</p>}
              </div>
              {(r.payout_status !== "not_started" || r.moolre_attempt_exists) ? (
                <div className="mt-3 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                  Provider reconciliation: <span className="font-semibold capitalize">{String(r.payout_status).replaceAll("_", " ")}</span>
                  <p className="mt-1">Manual actions are locked for provider-linked or unclassified requests. Finalized historical records must not be paid or refunded again.</p>
                  {r.payout_last_error && <p className="mt-1 text-destructive">{r.payout_last_error}</p>}
                  {(["pending", "approved"].includes(r.status) && r.moolre_attempt_exists && ["queued", "validating", "processing", "needs_review"].includes(r.payout_status)) && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        onClick={() => checkMoolre(r.id)}
                        disabled={busyId !== null || isError}
                        className="min-h-11 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-60"
                      >
                        {busyId === r.id ? "Checking…" : "Check Moolre status"}
                      </button>
                      {r.payout_status === "needs_review" && (
                        <button
                          onClick={() => cancelMoolre(r.id)}
                          disabled={busyId === r.id}
                          className="min-h-11 rounded-xl bg-destructive px-3 py-2 text-xs font-semibold text-destructive-foreground disabled:opacity-60"
                        >
                          Cancel & return funds
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (r.status === "pending" || r.status === "approved") ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {r.status === "pending" && (
                    <button
                      onClick={() => act(r.id, "approved")}
                      disabled={busyId === r.id}
                      className="min-h-11 px-3 py-2 rounded-xl bg-info text-info-foreground text-xs font-semibold disabled:opacity-60"
                    >
                      Approve
                    </button>
                  )}
                  {r.status === "approved" && <button
                    onClick={() => act(r.id, "paid")}
                    disabled={busyId === r.id}
                    className="min-h-11 px-3 py-2 rounded-xl bg-success text-success-foreground text-xs font-semibold disabled:opacity-60"
                  >
                    Mark Paid
                  </button>}
                  <button
                    onClick={() => act(r.id, "rejected")}
                    disabled={busyId === r.id}
                    className="min-h-11 px-3 py-2 rounded-xl bg-destructive text-destructive-foreground text-xs font-semibold disabled:opacity-60"
                  >
                    Reject
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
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
