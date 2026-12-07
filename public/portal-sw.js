// Business portals require a live connection for all private data and mutations.
// No CacheStorage, background sync, push payload handling or offline transaction queue.
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
 const request=event.request;
 if(request.method!=="GET"||request.mode!=="navigate"||new URL(request.url).origin!==self.location.origin)return;
 event.respondWith(fetch(request,{cache:"no-store"}).catch(()=>new Response(
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Kivora — Offline</title><body style="font:16px system-ui;padding:32px;max-width:480px;margin:auto"><h1>Connection required</h1><p>Reconnect to the internet to access your Kivora business workspace. No transaction has been submitted by this offline page.</p><a href="/portal">Try again</a></body></html>',
  {status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}})));
});
