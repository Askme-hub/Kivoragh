import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMatchingMoolrePayment } from "./moolre-verification";
import { isAllowedSubscriptionOrigin } from "./allowed-origins";

export const initiateSubscriptionCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ plan: z.enum(["starter", "premium"]), callbackOrigin: z.string().url().refine(isAllowedSubscriptionOrigin, "Invalid return address") }).parse(input))
  .handler(async ({ data, context }) => {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) throw new Error("Payments not configured");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { subscriptionRef, createSubscriptionIntent } = await import("./subscription-activate.server");
    const { data: unresolved, error: lookupError } = await supabaseAdmin.from("subscription_payment_intents").select("reference").eq("user_id", context.userId).in("status", ["pending", "review"]).limit(1).maybeSingle();
    if (lookupError) throw new Error("Could not verify existing subscription payments");
    if (unresolved) throw new Error("Resolve existing subscription payment " + unresolved.reference + " before starting a new one.");
    const reference = subscriptionRef("paystack");
    const amount = await createSubscriptionIntent(context.userId, data.plan, reference, "paystack");
    const { data: profile } = await supabaseAdmin.from("profiles").select("email").eq("id", context.userId).maybeSingle();
    const email = profile?.email ?? `${context.userId}@user.local`;
    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email, amount: Math.round(amount * 100), currency: "GHS", reference,
        callback_url: `${data.callbackOrigin}/subscription/callback?ref=${reference}`,
        metadata: { type: "subscription", plan: data.plan, user_id: context.userId },
      }),
    });
    const json: any = await res.json();
    if (!res.ok || !json.status) throw new Error("Payment initialization not confirmed. Contact support before retrying.");
    return { authorization_url: json.data.authorization_url as string, reference };
  });

const Channel = z.enum(["MTN", "TELECEL", "AT"]);
const Payer = z.string().trim().min(9).max(16).regex(/^[0-9+ ]+$/);

export const startSubscriptionMomo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    plan: z.enum(["starter", "premium"]), channel: Channel, payer: Payer,
    reference: z.string().max(80).optional(), otp: z.string().trim().regex(/^\d{4,10}$/).optional(),
    expected_amount: z.number().positive().optional(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { subscriptionRef, loadSubscriptionIntent, createSubscriptionIntent, recordSubscriptionFailure } = await import("./subscription-activate.server");
    let reference: string;
    let amount: number;
    if (data.reference) {
      const intent = await loadSubscriptionIntent(data.reference, "moolre", context.userId);
      if (!intent || intent.plan !== data.plan || intent.channel !== data.channel || intent.payer !== data.payer || intent.status !== "pending" || !data.otp) {
        throw new Error("Payment request cannot be resubmitted. Check its status before paying again.");
      }
      reference = intent.reference;
      amount = await createSubscriptionIntent(context.userId, data.plan, reference, "moolre", data.channel, data.payer);
    } else {
      if (data.otp) throw new Error("Missing payment reference");
      // Recover existing unresolved intents after closing or reloading the dialog.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: unresolved, error } = await supabaseAdmin.from("subscription_payment_intents").select("reference, amount, plan, provider").eq("user_id", context.userId).in("status", ["pending", "review"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error("Could not verify existing payments. Do not pay again.");
      if (unresolved) {
        if (unresolved.provider !== "moolre" || unresolved.plan !== data.plan) throw new Error("An unresolved subscription payment exists. Contact support with reference " + unresolved.reference + " before paying again.");
        return { reference: unresolved.reference, amount: Number(unresolved.amount), next: "review" as const, message: "An existing payment requires verification. Do not pay again." };
      }
      reference = subscriptionRef("moolre");
      amount = await createSubscriptionIntent(context.userId, data.plan, reference, "moolre", data.channel, data.payer);
      if (data.expected_amount !== undefined && Math.round(data.expected_amount * 100) !== Math.round(amount * 100)) {
        await recordSubscriptionFailure(reference, "moolre");
        throw new Error("Plan price has changed. Refresh the Plans page before paying.");
      }
    }
    const { moolreCollect } = await import("./moolre.server");
    try {
      const r = await moolreCollect({ channel: data.channel, payer: data.payer, amount, externalref: reference, otpcode: data.otp, label: `Kivora ${data.plan} plan` });
      if (r.next === "otp") return { reference, amount, next: "otp" as const, message: data.otp ? "Check the SMS code and try again." : r.message };
      // Provider errors can be ambiguous. Preserve the reference and poll rather than initiate a second charge.
      return { reference, amount, next: "prompt" as const, message: r.message };
    } catch {
      return { reference, amount, next: "prompt" as const, message: "Payment status uncertain. Check your phone and do not pay again." };
    }
  });

export const checkSubscriptionMomo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ reference: z.string().min(1).max(80) }).parse(input))
  .handler(async ({ data, context }) => {
    const { loadSubscriptionIntent, activateSubscription, recordSubscriptionFailure } = await import("./subscription-activate.server");
    const intent = await loadSubscriptionIntent(data.reference, "moolre", context.userId);
    if (!intent) return { status: "review" as const, reason: "Original payment intent unavailable. Contact support before paying again." };
    if (intent.status === "paid") return { status: "paid" as const };
    if (intent.status === "review") return { status: "review" as const, reason: intent.review_reason ?? "Payment requires review." };
    const { moolreStatus } = await import("./moolre.server");
    const s = await moolreStatus(data.reference);
    if (s.txstatus !== 0 && s.externalref !== data.reference) return { status: "review" as const, reason: "Payment reference could not be verified." };
    if (s.txstatus === 1) {
      if (!isMatchingMoolrePayment(s, { reference: intent.reference, amountGhs: Number(intent.amount) })) return { status: "review" as const, reason: "Payment amount requires review. Do not pay again." };
      return activateSubscription(intent.reference, "moolre", Math.round(Number(s.amount) * 100) / 100);
    }
    if (s.txstatus === 2) {
      await recordSubscriptionFailure(intent.reference, "moolre");
      const latest = await loadSubscriptionIntent(intent.reference, "moolre", context.userId);
      if (latest?.status === "paid") return { status: "paid" as const };
      if (latest?.status === "review") return { status: "review" as const, reason: latest.review_reason ?? "Payment requires review." };
      return { status: "failed" as const, reason: s.reason ?? "Payment was declined or cancelled." };
    }
    return { status: "pending" as const };
  });

export const verifySubscriptionPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ reference: z.string().min(1).max(200) }).parse(input))
  .handler(async ({ data, context }) => {
    const { loadSubscriptionIntent, activateSubscription, recordSubscriptionFailure } = await import("./subscription-activate.server");
    const intent = await loadSubscriptionIntent(data.reference, "paystack", context.userId);
    if (!intent) return { status: "review" as const, plan: null };
    if (intent.status === "paid") return { status: "paid" as const, plan: intent.plan };
    if (intent.status === "review") return { status: "review" as const, plan: intent.plan };
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) throw new Error("Payments not configured");
    const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(data.reference)}`, { headers: { Authorization: `Bearer ${secret}` } });
    const json: any = await res.json();
    if (!res.ok || !json.status) throw new Error("Verification not confirmed");
    const tx = json.data;
    if (tx?.reference !== intent.reference || tx?.currency !== "GHS") return { status: "review" as const, plan: intent.plan };
    if (tx.status === "success") {
      if (tx.amount !== Math.round(Number(intent.amount) * 100) || tx.metadata?.type !== "subscription" || tx.metadata?.user_id !== intent.user_id || tx.metadata?.plan !== intent.plan) return { status: "review" as const, plan: intent.plan };
      const result = await activateSubscription(intent.reference, "paystack", tx.amount / 100);
      return { status: result.status, plan: intent.plan };
    }
    if (["failed", "abandoned"].includes(tx.status)) {
      await recordSubscriptionFailure(intent.reference, "paystack");
      const latest = await loadSubscriptionIntent(intent.reference, "paystack", context.userId);
      return { status: latest?.status === "paid" ? "paid" as const : latest?.status === "review" ? "review" as const : "failed" as const, plan: intent.plan };
    }
    return { status: "review" as const, plan: intent.plan };
  });
