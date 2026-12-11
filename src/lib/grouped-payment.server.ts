import { moolreMasterStatus } from "./moolre.server";
import { isMatchedMasterFailure, isMissingMasterPayment, canCloseMatchedMasterFailure } from "./master-payment-status";

// Reconciliation only; initiation stays disabled until payer binding,
// OTP state, cross-ledger uniqueness and sandbox verification are ready.
export async function reconcileMasterPayment(reference: string) {
  if (!/^KVG-PAY-[a-f0-9]{32}$/.test(reference)) return "review";
  if (process.env.KIVORA_GROUPED_RECONCILIATION_ENABLED !== "true") return "disabled";
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as any;
  const { data: reservation, error } = await db.from("checkout_group_payment_requests")
    .select("group_id,reference,amount,currency,provider").eq("reference", reference).maybeSingle();
  if (error || !reservation || reservation.provider !== "moolre" || reservation.currency !== "GHS") return "review";
  const payment = await moolreMasterStatus(reference);
  if (isMissingMasterPayment(payment)) return "not_found";
  if (payment.txstatus === 0) return "pending";
  if (isMatchedMasterFailure(payment, reference, reservation.amount)) {
    if (!canCloseMatchedMasterFailure(payment,reference,reservation.amount)) return "failed";
    const closed=await db.rpc("pickup_close_verified_failed_payment",{_reference:reference,_amount:reservation.amount,_provider_transaction_id:payment.transactionId});
    return !closed.error&&closed.data?.status==="cancelled"?"cancelled":"failed";
  }
  const amount = typeof payment.amount === "string" && /^\d+(\.\d{1,2})?$/.test(payment.amount)
    ? Number(payment.amount) : typeof payment.amount === "number" ? payment.amount : NaN;
  if (payment.txstatus !== 1 || payment.reference !== reference || !payment.accountMatches ||
      payment.currency !== "GHS" || typeof payment.transactionId !== "string" ||
      !payment.transactionId.trim() || payment.transactionId.length > 200 ||
      !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(Number(reservation.amount)) ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 0.00001 ||
      Math.round(amount * 100) !== Math.round(Number(reservation.amount) * 100)) return "review";
  const recorded = await db.rpc("record_verified_checkout_group_payment", {
    _reference: reference, _provider_transaction_id: payment.transactionId,
    _verified_amount: amount, _currency: payment.currency,
  });
  if (recorded.error || recorded.data?.success !== true) return "review";
  const finalized = await db.rpc("finalize_verified_checkout_group", { _group_id: reservation.group_id });
  return !finalized.error && finalized.data?.success === true ? "finalized" : "review";
}
