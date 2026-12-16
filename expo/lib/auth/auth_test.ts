import { expect, test } from "bun:test";
import { requestPhoneSession } from "./phone-login";
import { emailAddress, loginError, normalizePhone, signInEmail, validateRegistration, visibleEmail } from "./identity";

test("Ghana phone formats resolve to the existing phone-only account identity", () => {
  for (const raw of ["024 123 4567", "+233241234567", "00233241234567", "241234567", "(024) 123-4567"]) {
    expect(normalizePhone(raw)).toBe("233241234567");
    expect(signInEmail(raw)).toBe("p233241234567@phone.kivora.shop");
  }
});
test("invalid lengths, foreign numbers and arbitrary identifiers are rejected", () => {
  for (const value of ["12345", "+234241234567", "023123456789", "024123456x", "0241;234567"]) expect(signInEmail(value)).toBeNull();
});
test("email auth normalizes user email, reserves the internal phone domain", () => {
  expect(signInEmail(" Buyer@Example.COM ")).toBe("buyer@example.com");
  expect(emailAddress("p233241234567@phone.kivora.shop")).toBeNull();
  expect(visibleEmail("p233241234567@phone.kivora.shop")).toBeNull();
  expect(visibleEmail("buyer@example.com")).toBe("buyer@example.com");
});
const signup = { name: "Ama K", email: "Ama@example.com", phone: "0241234567", password: "correct-password", referral: "abc1", agreed: true };
test("registration carries canonical phone, validated email, name and referral", () => {
  expect(validateRegistration(signup)).toEqual({ name: "Ama K", email: "ama@example.com", phone: "233241234567", referral: "ABC1" });
});
test("registration rejects missing consent, invalid phone, referral and password", () => {
  for (const change of [{ agreed: false }, { password: "short" }, { phone: "n/a" }, { referral: "a b" }, { email: "fake" }]) expect(() => validateRegistration({ ...signup, ...change })).toThrow();
});
test("auth errors do not expose raw server errors or account lookup", () => {
  expect(loginError({ message: "private details" })).not.toContain("private details");
  expect(loginError({ code: "email_not_confirmed" })).toContain("Confirm");
  expect(loginError({ status: 429 })).toContain("wait");
});

const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
test("phone sign-in returns the session the service issues and sends only phone and password", async () => {
  let sent = "";
  const fetcher = (async (_url: string, init: RequestInit) => { sent = String(init.body); return new Response(JSON.stringify({ access_token: "a", refresh_token: "r" }), { status: 200 }); }) as unknown as typeof fetch;
  expect(await requestPhoneSession("233241234567", "pw", fetcher, "https://x/api")).toEqual({ kind: "session", access_token: "a", refresh_token: "r" });
  expect(JSON.parse(sent)).toEqual({ action: "login", phone: "233241234567", password: "pw" });
});
test("a refused phone sign-in is final: wrong details and rate limits never fall back", async () => {
  expect(await requestPhoneSession("233241234567", "pw", answer(401, { error: "x" }), "https://x/api")).toEqual({ kind: "refused", status: 401 });
  expect(await requestPhoneSession("233241234567", "pw", answer(429, {}), "https://x/api")).toEqual({ kind: "refused", status: 429 });
});
test("an unreachable or malformed service is reported as unavailable, never as a session", async () => {
  const offline = (async () => { throw new TypeError("network"); }) as unknown as typeof fetch;
  for (const fetcher of [offline, answer(404, {}), answer(403, {}), answer(503, {}), answer(200, { access_token: "a" })])
    expect(await requestPhoneSession("233241234567", "pw", fetcher, "https://x/api")).toEqual({ kind: "unavailable" });
});
