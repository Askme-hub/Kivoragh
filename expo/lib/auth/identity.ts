// Matches Kivora's existing phone-only identity convention (src/lib/phone-auth.functions.ts).
// A phone linked to an email account must use the email in native sign-in until a dedicated API is available.
const PHONE = /^233[235]\d{8}$/;
const INTERNAL = /^p233[235]\d{8}@phone\.kivora\.shop$/i;
export function normalizePhone(value: string): string | null {
  const clean = value.trim().replace(/[\s()-]/g, "");
  const digits = clean.startsWith("+") ? clean.slice(1) : clean.startsWith("00") ? clean.slice(2) : clean;
  const normalized = digits.startsWith("0") ? "233" + digits.slice(1) : digits.length === 9 ? "233" + digits : digits;
  return PHONE.test(normalized) ? normalized : null;
}
export function isInternalEmail(value: string): boolean { return INTERNAL.test(value); }
export function emailAddress(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith("@phone.kivora.shop")) return null;
  return email;
}
export function signInEmail(identifier: string): string | null {
  if (identifier.includes("@")) return emailAddress(identifier);
  const phone = normalizePhone(identifier);
  return phone ? `p${phone}@phone.kivora.shop` : null;
}
export function visibleEmail(value: string | null | undefined): string | null {
  return value && !value.toLowerCase().endsWith("@phone.kivora.shop") ? value : null;
}
export type Registration = { name: string; email: string; phone: string; password: string; referral: string; agreed: boolean };
export function validateRegistration(input: Registration): { email: string; phone: string; name: string; referral: string } {
  const name = input.name.trim();
  const phone = normalizePhone(input.phone);
  const email = emailAddress(input.email);
  const referral = input.referral.trim().toUpperCase();
  if (name.length < 2 || name.length > 80) throw new Error("Enter your full name.");
  if (!email) throw new Error("Enter a valid email address.");
  if (!phone) throw new Error("Enter a valid Ghana phone number.");
  if (input.password.length < 8 || input.password.length > 72) throw new Error("Use a password with 8–72 characters.");
  if (!/^[A-Z0-9]{0,16}$/.test(referral)) throw new Error("Enter a valid referral code.");
  if (!input.agreed) throw new Error("Accept the Terms and Privacy Policy to continue.");
  return { email, phone, name, referral };
}
export function loginError(error: unknown): string {
  const e = error as { code?: unknown; status?: unknown; name?: unknown } | null;
  if (e?.code === "email_not_confirmed") return "Confirm your email before signing in.";
  if (e?.status === 429 || e?.code === "over_request_rate_limit") return "Too many attempts. Please wait and try again.";
  if (e?.name === "AuthRetryableFetchError" || e?.status === 0 || (typeof e?.status === "number" && e.status >= 500)) return "Kivora could not be reached. Check your connection and try again.";
  return "Could not sign in. Check your details. If you registered with email, use your email address.";
}
export function registrationError(error: unknown): string {
  const e = error as { code?: unknown; status?: unknown; name?: unknown } | null;
  if (e?.status === 429 || e?.code === "over_email_send_rate_limit") return "Please wait before requesting another confirmation email.";
  if (e?.code === "weak_password") return "Choose a stronger password with at least 8 characters.";
  if (e?.name === "AuthRetryableFetchError" || e?.status === 0 || (typeof e?.status === "number" && e.status >= 500)) return "Kivora could not be reached. Check your connection and try again.";
  return "Could not create your account. Check your details or try signing in if you already have an account.";
}
