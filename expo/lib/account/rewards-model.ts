export type ReferralEvent = {
  id: string; referrer_user_id: string; referred_user_type: string; event_type: string; status: string;
  qualification_amount: number | null; currency: string; created_at: string; qualified_at: string | null;
};
export function walletBalance(value: unknown, owner: string): number {
  if (!Array.isArray(value) || value.length > 1) throw new Error("Unexpected wallet response");
  if (!value.length) return 0; // Same as website when the customer has no wallet yet.
  const row = value[0];
  if (!row || row.user_id !== owner || row.currency !== "GHS" || typeof row.promotional_balance !== "number"
    || !Number.isFinite(row.promotional_balance) || row.promotional_balance < 0) throw new Error("Wallet unavailable");
  return row.promotional_balance;
}
export function referralCode(value: unknown): { code: string; userType: string } {
  if (!Array.isArray(value) || value.length !== 1) throw new Error("Referral code unavailable");
  const row = value[0];
  if (!row || typeof row.code !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(row.code)
    || !["customer","seller"].includes(row.user_type)) throw new Error("Referral code unavailable");
  return { code: row.code, userType: row.user_type };
}
export function inviteLink(code: string) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(code)) throw new Error("Invalid code");
  return "https://kivoragh.shop/login?ref=" + encodeURIComponent(code);
}
export function referralEvents(value: unknown, owner: string): ReferralEvent[] {
  if (!Array.isArray(value) || value.some(r => !r || typeof r.id !== "string" || r.referrer_user_id !== owner || typeof r.status !== "string")) throw new Error("Unexpected referral activity");
  return value as ReferralEvent[];
}
