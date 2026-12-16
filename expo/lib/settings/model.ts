export const APPEARANCE_MODES = ["system","light","dark"] as const;
export type AppearanceMode = typeof APPEARANCE_MODES[number];
export function appearanceMode(value: unknown): AppearanceMode {
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}
export function otpChallenge(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}
export function validOtp(value: string) { return /^\d{6}$/.test(value); }
export function otpState(phone: string | null, saved: string | null, verifiedAt: string | null, now=Date.now()) {
  if (!phone || phone !== saved || !verifiedAt) return "unverified" as const;
  const time=Date.parse(verifiedAt);
  if (!Number.isFinite(time) || time>now) return "unverified" as const;
  return now-time<24*3600_000 ? "fresh" as const : "renew" as const;
}
export function verificationMessage(status: number, action: "send"|"verify") {
  if (status===401) return "Please sign in again.";
  if (status===429) return "Too many requests. Please wait before trying again.";
  if (status===409) return "This number cannot be verified. Contact Kivora support.";
  if (status===404) return "Mobile phone verification is not active yet. You can verify on the website.";
  if (status===400 && action==="verify") return "Invalid or expired code. Request a new code if needed.";
  return "Verification is temporarily unavailable. Please try again later.";
}
