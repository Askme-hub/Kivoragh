import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMatchingMoolrePayment } from "./moolre-verification";

async function adminClient(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.from("user_roles").select("role")
    .eq("user_id", userId).eq("role", "admin").maybeSingle();
  if (error || !data) throw new Error("Admin access required");
  return supabaseAdmin;
}

const PAGE_SIZE = 25;

export const listSubscriptionIntents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    filter: z.enum(["unresolved", "failed", "paid", "all"]),
    page: z.number().int().min(0).max(10000),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await adminClient(context.userId);
    let query = db.from("subscription_payment_intents")
      .select("reference,user_id,plan,amount,currency,provider,status,verified_amount,verified_at,period_end,review_reason,created_at", { count: "exact" });
    if (data.filter === "unresolved") query = query.in("status", ["pending", "review"]);
    else if (data.filter !== "all") query = query.eq("status", data.filter);
    const { data: rows, error, count } = await query
      .order("created_at", { ascending: false }).order("reference")
      .range(data.page * PAGE_SIZE, (data.page + 1) * PAGE_SIZE - 1);
    if (error) throw new Error("Could not load subscription payments");
    const ids = [...new Set((rows ?? []).map(row => row.user_id))];
    const shops = ids.length ? await db.from("seller_profiles").select("user_id,shop_name").in("user_id", ids) : { data: [], error: null };
    if (shops.error) throw new Error("Could not load seller names");
    const names = new Map((shops.data ?? []).map(row => [row.user_id, row.shop_name]));
    return { rows: (rows ?? []).map(row => ({ ...row, shop_name: names.get(row.user_id) ?? "Unknown shop" })), total: count ?? 0, pageSize: PAGE_SIZE };
  });

export const reconcileSubscriptionIntent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ reference: z.string().trim().min(1).max(200) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await adminClient(context.userId);
    const { data: intent, error } = await db.from("subscription_payment_intents")
      .select("reference,user_id,plan,amount,provider,status").eq("reference", data.reference).maybeSingle();
    if (error || !intent) throw new Error("No saved payment intent. Legacy payments require separate manual reconciliation.");
    if (intent.status === "paid") return { status: "paid", message: "Payment already recorded; no additional activation." };
    const { activateSubscription, recordSubscriptionFailure } = await import("./subscription-activate.server");
    const amount = Number(intent.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("Invalid stored amount");
    let outcome: "success" | "failed" | "pending" | "mismatch" = "pending";
    if (intent.provider === "moolre") {
      const { moolreStatus } = await import("./moolre.server");
      const tx = await moolreStatus(intent.reference);
      if (tx.txstatus !== 0 && tx.externalref !== intent.reference) outcome = "mismatch";
      else if (tx.txstatus === 1) outcome = isMatchingMoolrePayment(tx, { reference: intent.reference, amountGhs: amount }) ? "success" : "mismatch";
      else if (tx.txstatus === 2) outcome = "failed";
    } else if (intent.provider === "paystack") {
      const secret = process.env.PAYSTACK_SECRET_KEY;
      if (!secret) throw new Error("Paystack not configured");
      const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(intent.reference)}`, { headers: { Authorization: `Bearer ${secret}` } });
      const json: any = await res.json();
      if (!res.ok || !json.status) throw new Error("Provider status not confirmed");
      const tx = json.data;
      if (tx?.reference !== intent.reference || tx?.currency !== "GHS") outcome = "mismatch";
      else if (tx.status === "success") outcome = tx.amount === Math.round(amount * 100) && tx.metadata?.type === "subscription" && tx.metadata?.user_id === intent.user_id && tx.metadata?.plan === intent.plan ? "success" : "mismatch";
      else if (["failed", "abandoned"].includes(tx.status)) outcome = "failed";
    } else throw new Error("Unknown payment provider");

    if (outcome === "mismatch") return { status: "review", message: "Provider details do not match the saved agreement. No changes made; investigate the provider record." };
    if (outcome === "pending") return { status: "pending", message: "Provider has not confirmed a final result. No changes made." };
    if (outcome === "success") {
      const result = await activateSubscription(intent.reference, intent.provider === "moolre" ? "moolre" : "paystack", amount);
      return result.status === "paid"
        ? { status: "paid", message: "Verified payment recorded through atomic activation." }
        : { status: "review", message: result.reason ?? "Verified payment requires manual review." };
    }
    // A review record is not cleared by a conflicting provider failure response.
    if (intent.status === "review") return { status: "review", message: "Provider reports failure, but the existing review record must be reconciled manually." };
    await recordSubscriptionFailure(intent.reference, intent.provider === "moolre" ? "moolre" : "paystack");
    const { data: latest, error: latestError } = await db.from("subscription_payment_intents").select("status").eq("reference", intent.reference).single();
    if (latestError || !latest) throw new Error("Could not confirm reconciliation result");
    return { status: latest.status, message: latest.status === "failed" ? "Provider confirmed failure. No plan activated." : "Payment status changed during verification. Review the latest record." };
  });
