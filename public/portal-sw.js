// Business workspaces are network-only. Never cache private dashboard data,
// customer records, authenticated API responses, or payment transactions.
self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  // If this origin previously served the shopper app, retire its obsolete caches.
  const names=await caches.keys();
  const old=new Set(["html-navigations","images","static-assets","public-catalogue-images-v2"]);
  await Promise.all(names.filter(name=>old.has(name)||name.startsWith("workbox-precache")).map(name=>caches.delete(name)));
  await self.clients.claim();
})()));
self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET"||request.mode!=="navigate"||new URL(request.url).origin!==self.location.origin)return;
  // Do not intercept authentication callbacks or API paths, even on navigation.
  const url=new URL(request.url);
  if(url.pathname.startsWith("/api/")||url.pathname.startsWith("/~oauth/")||url.search||url.pathname==="/reset-password")return;
  event.respondWith(fetch(request,{cache:"no-store"}).catch(()=>new Response(
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kivora — Offline</title><body style="font-family:system-ui,sans-serif;padding:32px"><h1>You are offline</h1><p>Reconnect to the internet to access your Kivora business workspace. No transactions can be completed offline.</p><a href="/portal">Try again</a></body></html>',
    {status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"}}
  )));
});
