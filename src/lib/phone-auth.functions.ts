import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Phone accounts get a private internal address; no SMS or email is sent. */
const phoneEmail = (p: string) => `p${p}@phone.kivora.shop`;

async function tokensFor(email: string, password: string, phone?: string, owner?: string | null) {
  const { createClient } = await import("@supabase/supabase-js");
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Authentication temporarily unavailable");
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) return null;
  if (phone) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const id = data.session.user.id;
    const { data: profile, error: profileError } = await supabaseAdmin.from("profiles").select("phone").eq("id", id).maybeSingle();
    const { data: current, error: currentError } = await supabaseAdmin.from("profiles").select("id")
      .eq("phone", phone).not("phone_verified_at", "is", null).limit(2);
    if (profileError || currentError) throw new Error("Authentication temporarily unavailable");
    const matches = owner ? id === owner && current?.length === 1 && current[0].id === id
      : current?.length === 0 || current?.length === 1 && current[0].id === id;
    if (profile?.phone !== phone || !matches) {
      await client.auth.signOut({ scope: "local" });
      return null;
    }
  }
  return { access_token: data.session.access_token, refresh_token: data.session.refresh_token };
}

export const phoneLogin = createServerFn({ method: "POST" })
  .inputValidator((i) => z.object({ phone: z.string().trim().min(7).max(20), password: z.string().min(1).max(72) }).parse(i))
  .handler(async ({ data }) => {
    const { normalizeGhanaPhone } = await import("./sms.server");
    const phone = normalizeGhanaPhone(data.phone);
    if (!/^233[235]\d{8}$/.test(phone)) throw new Error("Enter a valid Ghana phone number");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin.from("profiles").select("id")
      .eq("phone", phone).not("phone_verified_at", "is", null).limit(2);
    if (error) throw new Error("Authentication temporarily unavailable");
    if ((rows?.length ?? 0) > 1) throw new Error("Wrong phone number or password");
    const owner = rows?.length === 1 ? rows[0].id : null;
    let email = phoneEmail(phone);
    if (owner) {
      const { data: identity, error: identityError } = await supabaseAdmin.auth.admin.getUserById(owner);
      if (identityError) throw new Error("Authentication temporarily unavailable");
      email = identity.user?.email ?? "";
    }
    if (email) {
      const t = await tokensFor(email, data.password, phone, owner);
      if (t) return t;
    }
    throw new Error("Wrong phone number or password");
  });

export const phoneSignup = createServerFn({ method: "POST" })
  .inputValidator((i) => z.object({
    name: z.string().trim().min(2).max(80),
    phone: z.string().trim().min(7).max(20),
    password: z.string().min(8).max(72),
    referral_code: z.string().trim().max(16).optional(),
  }).parse(i))
  .handler(async ({ data }) => {
    const { normalizeGhanaPhone } = await import("./sms.server");
    const phone = normalizeGhanaPhone(data.phone);
    if (!/^233[235]\d{8}$/.test(phone)) throw new Error("Enter a valid Ghana phone number");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: taken, error: lookupError } = await supabaseAdmin.from("profiles").select("id").eq("phone", phone).limit(1);
    if (lookupError) throw new Error("Registration temporarily unavailable");
    if (taken?.length) throw new Error("This phone number already has an account. Please log in.");
    const email = phoneEmail(phone);
    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email, password: data.password, email_confirm: true,
      user_metadata: { display_name: data.name, phone, terms_accepted_at: new Date().toISOString(), referral_code: (data.referral_code || "").trim().toUpperCase() },
    });
    if (error || !created.user) throw new Error(error?.message?.includes("registered") ? "This phone number already has an account." : "Could not create account");
    await supabaseAdmin.from("profiles").update({ phone, email: null, terms_accepted_at: new Date().toISOString() }).eq("id", created.user.id);
    const t = await tokensFor(email, data.password);
    if (!t) throw new Error("Account created. Please log in.");
    return t;
  });
