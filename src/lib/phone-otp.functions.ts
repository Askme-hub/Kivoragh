import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const PhoneInput = z.object({ phone: z.string().trim().min(7).max(20) });

export const sendPhoneOTP = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => PhoneInput.parse(i))
  .handler(async ({ data, context }) => {
    const { normalizeGhanaPhone, sendSMS } = await import("./sms.server");
    const phone = normalizeGhanaPhone(data.phone);
    if (!/^233[235]\d{8}$/.test(phone)) throw new Error("Enter a valid Ghana phone number");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: owners, error: ownerError } = await supabaseAdmin.from("profiles")
      .select("id").eq("phone", phone).not("phone_verified_at", "is", null)
      .neq("id", context.userId).limit(1);
    if (ownerError || owners?.length) throw new Error("This phone number cannot be verified.");
    // Rate limit: max 3 codes per 10 minutes, 60s between sends
    const since = new Date(Date.now() - 10 * 60_000).toISOString();
    const { data: recent } = await supabaseAdmin
      .from("phone_verifications").select("created_at")
      .eq("user_id", context.userId).gte("created_at", since)
      .order("created_at", { ascending: false });
    if ((recent?.length ?? 0) >= 3) throw new Error("Too many codes requested. Try again in 10 minutes.");
    if (recent?.[0] && Date.now() - new Date(recent[0].created_at).getTime() < 60_000)
      throw new Error("Please wait a minute before requesting another code.");

    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const code = String(arr[0] % 1_000_000).padStart(6, "0");
    // Save the code and send the SMS at the same time to cut waiting.
    const [{ error }, r] = await Promise.all([
      supabaseAdmin.from("phone_verifications").insert({
        user_id: context.userId, phone,
        code_hash: await sha256(`${phone}:${code}`),
        expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
      }),
      sendSMS(phone, `${code} is your Kivora code. Valid 5 mins. Do not share.`),
    ]);
    if (error) throw new Error("Could not create code");
    if (!r.ok) throw new Error("Could not send SMS. Check the number and try again.");
    return { ok: true };
  });

export const verifyPhoneOTP = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => PhoneInput.extend({ code: z.string().regex(/^\d{6}$/) }).parse(i))
  .handler(async ({ data, context }) => {
    const { normalizeGhanaPhone } = await import("./sms.server");
    const phone = normalizeGhanaPhone(data.phone);
    if (!/^233[235]\d{8}$/.test(phone)) throw new Error("Enter a valid Ghana phone number");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("phone_verifications").select("*")
      .eq("user_id", context.userId).eq("phone", phone)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle();
    if (!row || row.verified_at) throw new Error("Request a new code");
    if (new Date(row.expires_at).getTime() < Date.now()) throw new Error("Code expired. Request a new one.");
    if (row.attempts >= 5) throw new Error("Too many attempts. Request a new code.");
    if ((await sha256(`${phone}:${data.code}`)) !== row.code_hash) {
      await supabaseAdmin.from("phone_verifications").update({ attempts: row.attempts + 1 })
        .eq("id", row.id).eq("attempts", row.attempts).is("verified_at", null);
      throw new Error("Incorrect code");
    }
    const now = new Date().toISOString();
    // Claim the pending code without issuing a COD verification proof yet.
    const { data: claimed, error: claimError } = await supabaseAdmin.from("phone_verifications")
      .update({ attempts: 5 }).eq("id", row.id).eq("attempts", row.attempts)
      .is("verified_at", null).gt("expires_at", now).select("id").maybeSingle();
    if (claimError || !claimed) throw new Error("Request a new code");
    const { data: updated, error: updateError } = await supabaseAdmin.from("profiles")
      .update({ phone, phone_verified_at: now }).eq("id", context.userId).select("id").maybeSingle();
    if (updateError || !updated) throw new Error("This phone number cannot be verified.");
    const { error: proofError } = await supabaseAdmin.from("phone_verifications")
      .update({ verified_at: now }).eq("id", row.id).eq("attempts", 5).is("verified_at", null);
    if (proofError) throw new Error("Could not complete verification. Request a new code.");
    return { ok: true };
  });

/** Server-only check used by COD order placement (verified within 24h). */
export async function isPhoneVerified(admin: any, userId: string, phone: string) {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data } = await admin.from("phone_verifications").select("id")
    .eq("user_id", userId).eq("phone", phone).gte("verified_at", since).limit(1);
  return (data?.length ?? 0) > 0;
}
