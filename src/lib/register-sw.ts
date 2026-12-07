import { portalForHost } from "./portal-domains";

const SW_URL = "/sw.js";
const PORTAL_SW_URL = "/portal-sw.js";

function isBlockedContext(): boolean {
  if (!import.meta.env.PROD) return true;
  if (typeof window === "undefined") return true;
  try {
    if (window.self !== window.top) return true;
  } catch {
    return true;
  }
  const host = window.location.hostname;
  if (host.startsWith("id-preview--") || host.startsWith("preview--")) return true;
  if (host === "lovableproject.com" || host.endsWith(".lovableproject.com")) return true;
  if (host === "lovableproject-dev.com" || host.endsWith(".lovableproject-dev.com")) return true;
  if (host === "beta.lovable.dev" || host.endsWith(".beta.lovable.dev")) return true;
  if (new URLSearchParams(window.location.search).has("sw")) {
    if (new URLSearchParams(window.location.search).get("sw") === "off") return true;
  }
  return false;
}

async function unregisterApp() {
  if (!("serviceWorker" in navigator)) return;
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.allSettled(
    regs
      .filter((r) => (r.active?.scriptURL || r.installing?.scriptURL || r.waiting?.scriptURL || "").match(/\/(?:sw|portal-sw)\.js$/))
      .map((r) => r.unregister()),
  );
}

/** Registers the offline service worker, but never in dev, iframes, Lovable previews, or ?sw=off. */
export async function registerServiceWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  if (isBlockedContext()) {
    await unregisterApp();
    return;
  }
  try {
    const hadController = !!navigator.serviceWorker.controller;
    const worker = portalForHost(window.location.hostname) ? PORTAL_SW_URL : SW_URL;
    await navigator.serviceWorker.register(worker, { scope: "/" });
    // A new version took control (autoUpdate + skipWaiting): offer a refresh instead of a surprise reload.
    let shown = false;
    navigator.serviceWorker.addEventListener("controllerchange", async () => {
      if (!hadController || shown) return;
      shown = true;
      const { toast } = await import("sonner");
      toast("A new version of Kivora is ready", {
        description: "Tap refresh to get the latest updates.",
        duration: Infinity,
        action: { label: "Refresh", onClick: () => window.location.reload() },
      });
    });
  } catch (err) {
    console.warn("Service worker registration failed", err);
  }
}
