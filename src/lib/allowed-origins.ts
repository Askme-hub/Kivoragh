/** Origins Kivora may send payment providers back to. */
const ALLOWED_HOSTS = [
  "kivoragh.shop", "www.kivoragh.shop", "edwam.shop", "www.edwam.shop",
  "tobiton.shop", "www.tobiton.shop", "kivoragh.lovable.app", "localhost",
];

export function isAllowedAppOrigin(value: string): boolean {
  try {
    const u = new URL(value);
    if (u.origin !== value.replace(/\/$/, "")) return false;
    if (u.hostname === "localhost") return true;
    if (u.protocol !== "https:") return false;
    return ALLOWED_HOSTS.includes(u.hostname) || /^[a-z0-9-]+--7ead7f49-a03e-492d-8f25-988581215054\.lovable\.app$/.test(u.hostname);
  } catch {
    return false;
  }
}

/** Seller billing may return to the dedicated seller workspace, not other business portals. */
export function isAllowedSubscriptionOrigin(value: string): boolean {
  return value === "https://seller.kivoragh.shop" || isAllowedAppOrigin(value);
}

/** Only real browser push services may receive push requests. */
const PUSH_HOST_SUFFIXES = [
  ".googleapis.com", ".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com",
];
export function isAllowedPushEndpoint(value: string): boolean {
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || (u.port && u.port !== "443")) return false;
    const h = u.hostname.toLowerCase();
    return h === "fcm.googleapis.com" || PUSH_HOST_SUFFIXES.some((s) => h.endsWith(s));
  } catch {
    return false;
  }
}

/** Reject links that point at the server's own network rather than a public site. */
export function isPublicHttpsUrl(value: string): boolean {
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || (u.port && u.port !== "443") || u.username || u.password) return false;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.startsWith("[") || !h.includes(".")) return false;
    return true;
  } catch {
    return false;
  }
}

/** Strip control characters and links from user text placed into SMS. */
export function smsSafe(value: string | null | undefined, max = 80): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/(https?:\/\/|www\.)\S*/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
