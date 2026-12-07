import {describe,it,expect} from "vitest";
import {PORTALS,portalAllowsPage,portalPageRedirect} from "./portal-domains";
import {portalManifest} from "./portal-pwa";
import {portalIconResponse} from "./portal-icon-response";
describe("dedicated portal identities",()=>{
 it("serves distinct correctly sized PNG icons for every installed app",async()=>{
  const fingerprints=new Set<string>();
  for(const host of Object.keys(PORTALS)){
   const m=portalManifest(host)!;
   expect(m.id).toBe("/portal");
   expect(m.icons.length).toBe(3);
   expect(m.icons.some(i=>i.purpose==="maskable")).toBe(true);
   for(const icon of m.icons){
    const r=portalIconResponse(new Request("https://"+host+icon.src))!;
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    const b=new Uint8Array(await r.arrayBuffer()),v=new DataView(b.buffer);
    expect(Array.from(b.slice(0,8))).toEqual([137,80,78,71,13,10,26,10]);
    const size=parseInt(icon.sizes);
    expect(v.getUint32(16)).toBe(size);expect(v.getUint32(20)).toBe(size);
    if(size===192)fingerprints.add(Array.from(b.slice(41,44)).join(","));
   }
   expect(portalIconResponse(new Request("https://"+host+"/app-touch-v2.png"))?.headers.get("location")).toContain(m.icons[0].src);
  }
  expect(fingerprints.size).toBe(4);
 });
 it("preserves business navigation while excluding unrelated workspaces",()=>{
  const seller=PORTALS["seller.kivoragh.shop"],admin=PORTALS["admin.kivoragh.shop"],pos=PORTALS["pos.kivoragh.shop"],pickup=PORTALS["pickup.kivoragh.shop"];
  expect(portalAllowsPage(seller,"/seller/orders")).toBe(true);
  expect(portalAllowsPage(seller,"/staff-invite")).toBe(true);
  expect(portalAllowsPage(admin,"/seller")).toBe(false);
  expect(portalAllowsPage(seller,"/admin")).toBe(false);
  expect(portalAllowsPage(pos,"/seller/pos")).toBe(true);
  expect(portalAllowsPage(pos,"/seller/wallet")).toBe(false);
  expect(portalAllowsPage(pos,"/staff-pos")).toBe(true);
  expect(portalAllowsPage(pickup,"/admin")).toBe(false);
  for(const p of Object.values(PORTALS)){
   expect(portalAllowsPage(p,"/cart")).toBe(false);
   expect(portalAllowsPage(p,"/login")).toBe(true);
   expect(portalAllowsPage(p,"/terms")).toBe(true);
  }
 });
 it("redirects documents without intercepting callbacks, API calls, assets or mutations",()=>{
  const req=(host:string,path:string,method="GET",accept="text/html")=>new Request("https://"+host+path,{method,headers:{accept}});
  const host="admin.kivoragh.shop";
  expect(portalPageRedirect(req(host,"/seller/orders"))?.headers.get("location")).toBe("/portal");
  for(const path of ["/portal","/admin/orders","/login","/~oauth/callback","/subscription/callback","/payment/callback","/api/public/moolre-webhook","/_serverFn/foo"])expect(portalPageRedirect(req(host,path))).toBeNull();
  expect(portalPageRedirect(req(host,"/cart","POST"))).toBeNull();
  expect(portalPageRedirect(req(host,"/asset.js","GET","*/*"))).toBeNull();
  expect(portalPageRedirect(req("kivoragh.shop","/cart"))).toBeNull();
 });
});
