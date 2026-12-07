export const MARKETPLACE_ORIGIN = "https://kivoragh.shop";
export const SELLER_ORIGIN = "https://seller.kivoragh.shop";
export const ADMIN_ORIGIN = "https://admin.kivoragh.shop";
export const POS_ORIGIN = "https://pos.kivoragh.shop";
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

// UX boundary only: authorization continues to be enforced by the existing route guards and RLS.
const within=(path:string,base:string)=>path===base||path.startsWith(base+"/");
export function portalAllowsPage(portal:Portal,pathname:string):boolean{
 const path=pathname.replace(/\/$/,"")||"/";
 if(["/","/portal","/login","/forgot-password","/reset-password","/terms","/privacy","/~oauth/callback","/payment/callback","/subscription/callback","/payment/success","/payment/failed"].includes(path))return true;
 if(portal.kind==="seller")return within(path,"/seller")||["/pos-scanner","/staff-invite","/staff-pos"].includes(path);
 if(portal.kind==="admin")return within(path,"/admin");
 if(portal.kind==="pos")return ["/staff-invite","/staff-pos","/pos-scanner"].includes(path)||within(path,"/seller/pos");
 return within(path,"/pickup");
}
// Canonicalize old seller UI URLs only on the two customer hostnames.
 // Keep aliases, development, callbacks and legacy staff/scanner links unchanged.
export function canonicalSellerPage(hostname:string,pathname:string,search="",hash=""):string|null{
 const host=hostname.toLowerCase();
 if(host!=="kivoragh.shop"&&host!=="www.kivoragh.shop")return null;
 if(!within(pathname,"/seller"))return null;
 // Set URL components independently so a path can never replace the trusted origin.
 const destination=new URL(SELLER_ORIGIN);
 destination.pathname=pathname;
 destination.search=search;
 destination.hash=hash;
 return destination.href;
}
export function portalPageRedirect(request:Request):Response|null{
 const url=new URL(request.url),portal=portalForHost(url.hostname);
 if(!["GET","HEAD"].includes(request.method)||!(request.headers.get("accept")||"").includes("text/html"))return null;
 const sellerDestination=canonicalSellerPage(url.hostname,url.pathname,url.search);
 if(sellerDestination)return new Response(null,{status:302,headers:{Location:sellerDestination,"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow"}});
 if(!portal)return null;
 // Provider endpoints and infrastructure are not UI pages.
 if(["/api","/lovable","/_serverFn","/~oauth"].some(base=>within(url.pathname,base)))return null;
 if(portalAllowsPage(portal,url.pathname))return null;
 return new Response(null,{status:302,headers:{Location:"/portal","Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow"}});
}
