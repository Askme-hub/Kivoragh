export const MARKETPLACE_ORIGIN = "https://kivoragh.shop";
export const PORTALS = {
  "seller.kivoragh.shop": { name: "Kivora Seller", description: "Manage your shop, products, orders and finances.", destination: "/seller", kind: "seller" },
  "admin.kivoragh.shop": { name: "Kivora Control", description: "Authorized marketplace administration.", destination: "/admin", kind: "admin" },
  "pos.kivoragh.shop": { name: "Kivora POS", description: "Open your assigned store or owner POS.", destination: "/staff-invite", kind: "pos" },
  "pickup.kivoragh.shop": { name: "Kivora Pickup", description: "The pickup partner network is under development.", destination: null, kind: "pickup" },
} as const;
export type Portal = (typeof PORTALS)[keyof typeof PORTALS];
export function portalForHost(hostname: string): Portal | null {
  const host = hostname.toLowerCase();
  return Object.prototype.hasOwnProperty.call(PORTALS, host) ? PORTALS[host as keyof typeof PORTALS] : null;
}
// Only a bare portal home URL is redirected. Never rewrite callbacks, API requests,
// invite or scanner routes, or other existing routes. The destination is same-origin.
export function portalHomeRedirect(request: Request): Response | null {
  const url = new URL(request.url);
  if (!["GET", "HEAD"].includes(request.method) || url.pathname !== "/" || url.search || !portalForHost(url.hostname)) return null;
  return new Response(null, { status: 302, headers: { Location: "/portal", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
}
