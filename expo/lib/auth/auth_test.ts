import { expect, test } from "bun:test";
import { createChunkStorage, type Vault } from "./chunk-storage";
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

function fakeVault() {
  const data = new Map<string, string>();
  let failure: string | null = null;
  const vault: Vault = {
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => { if (key === failure) throw new Error("vault write failure"); data.set(key, value); },
    removeItem: async (key) => { data.delete(key); },
  };
  return { data, vault, fail: (key: string | null) => { failure = key; } };
}
test("large Unicode sessions roundtrip in short chunks and restore on new instance", async () => {
  const fake = fakeVault();
  const secure = createChunkStorage(fake.vault);
  const secret = "🇬🇭🙂".repeat(900) + "test-session";
  await secure.setItem("auth", secret);
  expect(await createChunkStorage(fake.vault).getItem("auth")).toBe(secret);
  for (const value of fake.data.values()) expect(new TextEncoder().encode(value).length).toBeLessThanOrEqual(1800);
});
test("rotated sessions replace old values and remove previous encrypted pieces", async () => {
  const fake = fakeVault();
  const secure = createChunkStorage(fake.vault);
  await secure.setItem("auth", "old".repeat(500));
  await secure.setItem("auth", "new");
  expect(await secure.getItem("auth")).toBe("new");
  expect([...fake.data.keys()].some((key) => key.startsWith("auth.a."))).toBe(false);
});
test("a failed rotation does not publish an incomplete session", async () => {
  const fake = fakeVault();
  const secure = createChunkStorage(fake.vault);
  await secure.setItem("auth", "original");
  fake.fail("auth.b.1");
  await expect(secure.setItem("auth", "replacement".repeat(100))).rejects.toThrow();
  expect(await secure.getItem("auth")).toBe("original");
  expect([...fake.data.keys()].some((key) => key.startsWith("auth.b."))).toBe(false);
});
test("sign out deletes all encrypted chunks and manifest", async () => {
  const fake = fakeVault();
  const secure = createChunkStorage(fake.vault);
  await secure.setItem("auth", "original".repeat(300));
  await secure.setItem("auth", "rotated".repeat(300));
  await secure.removeItem("auth");
  expect(await secure.getItem("auth")).toBeNull();
  expect(fake.data.size).toBe(0);
});
test("missing chunks fail closed rather than returning a partial session", async () => {
  const fake = fakeVault();
  const secure = createChunkStorage(fake.vault);
  await secure.setItem("auth", "original".repeat(300));
  fake.data.delete("auth.a.1");
  await expect(secure.getItem("auth")).rejects.toThrow("incomplete");
});
test("concurrent writes are serialized", async () => {
  const fake = fakeVault();
  const secure = createChunkStorage(fake.vault);
  await Promise.all([secure.setItem("auth", "first"), secure.setItem("auth", "second")]);
  expect(await secure.getItem("auth")).toBe("second");
});
