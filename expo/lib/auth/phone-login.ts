import { SITE_URL } from "@/lib/config";

/** Kivora's phone sign-in service finds the account a verified phone number belongs to on the server,
 * exactly as the website does, and returns only a session. The app never sees the private email mapping. */
export type PhoneSession =
  | { kind: "session"; access_token: string; refresh_token: string }
  | { kind: "refused"; status: 400 | 401 | 429 }
  // Service not reachable from here (not published yet, Quick view's browser origin, offline, server fault).
  | { kind: "unavailable" };

export function phoneAuthUrl(): string {
  // Static dot access, the one form Metro inlines at build time.
  const project = process.env.EXPO_PUBLIC_LOVABLE_API_URL;
  return (project || SITE_URL).replace(/\/+$/, "") + "/api/public/mobile-auth";
}

export async function requestPhoneSession(phone: string, password: string, fetcher: typeof fetch = fetch, url = phoneAuthUrl()): Promise<PhoneSession> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetcher(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ action: "login", phone, password }),
      signal: controller.signal,
    });
    if (response.status === 400 || response.status === 401 || response.status === 429) return { kind: "refused", status: response.status };
    if (!response.ok) return { kind: "unavailable" };
    const body = (await response.json()) as { access_token?: unknown; refresh_token?: unknown } | null;
    if (typeof body?.access_token !== "string" || typeof body.refresh_token !== "string" || !body.access_token || !body.refresh_token) return { kind: "unavailable" };
    return { kind: "session", access_token: body.access_token, refresh_token: body.refresh_token };
  } catch {
    return { kind: "unavailable" };
  } finally {
    clearTimeout(timeout);
  }
}
