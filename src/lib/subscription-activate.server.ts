// Server-only subscription intents and atomic activation.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
export type PaidPlan = "starter" | "premium";
export type SubscriptionProvider = "moolre" | "paystack";

export function subscriptionRef(provider: SubscriptionProvider) {
  return (provider === "moolre" ? "SUB-" : "SUB_") + crypto.randomUUID();
}

export async function loadSubscriptionIntent(reference: string, provider: SubscriptionProvider, userId?: string) {
  const { data, error } = await supabaseAdmin.from("subscription_payment_intents")
    .select("*").eq("reference", reference).eq("provider", provider).maybeSingle();
  if (error) throw new Error("Could not verify subscription intent");
  if (data && userId && data.user_id !== userId) throw new Error("Subscription mismatch");
  return data;
}

export async function createSubscriptionIntent(userId: string, plan: PaidPlan, reference: string, provider: SubscriptionProvider, channel?: string, payer?: string) {
  const { data, error } = await supabaseAdmin.rpc("create_subscription_payment_intent", {
    _user_id: userId, _plan: plan, _reference: reference, _provider: provider,
    _channel: channel, _payer: payer,
  });
  if (error) throw new Error(error.message);
  const amount = Number(data);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Invalid subscription price");
  return amount;
}

export async function recordSubscriptionFailure(reference: string, provider: SubscriptionProvider) {
  const { error } = await supabaseAdmin.from("subscription_payment_intents")
    .update({ status: "failed", updated_at: new Date().toISOString() })
    .eq("reference", reference).eq("provider", provider).eq("status", "pending");
  if (error) throw new Error("Could not record payment failure");
}

export async function activateSubscription(reference: string, provider: SubscriptionProvider, amount: number) {
  const intent = await loadSubscriptionIntent(reference, provider);
  if (!intent) return { status: "review" as const, reason: "Missing original payment intent. Contact support before paying again." };
  const { data, error } = await supabaseAdmin.rpc("finalize_verified_subscription_payment", {
    _reference: reference, _provider: provider, _amount: amount,
  });
  if (error) throw new Error("Subscription reconciliation failed: " + error.message);
  const result = data as { status?: string; period_end?: string; reason?: string } | null;
  if (result?.status === "review") return { status: "review" as const, reason: result.reason ?? "Payment requires review" };
  if (result?.status !== "activated" && result?.status !== "already_paid") throw new Error("Unexpected subscription reconciliation result");
  if (result.status === "activated") {
    try {
      const expires = new Date(result.period_end!);
      const { trySendSMS } = await import("./sms.server");
      const { data: sp } = await supabaseAdmin.from("seller_profiles").select("phone").eq("user_id", intent.user_id).maybeSingle();
      if (sp?.phone) await trySendSMS(sp.phone, `Kivora: Your ${intent.plan.toUpperCase()} plan is now active until ${expires.toDateString()}. Thank you!`);
      await supabaseAdmin.from("inbox_messages").insert({
        user_id: intent.user_id, title: `${intent.plan} plan activated`,
        body: `Your Kivora subscription is active until ${expires.toDateString()}.`,
      });
    } catch (e) { console.warn("Subscription notification failed", e); }
  }
  return { status: "paid" as const };
}
