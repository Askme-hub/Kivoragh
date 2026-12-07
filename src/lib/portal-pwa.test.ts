import {describe,it,expect} from "vitest";
import {PORTALS} from "./portal-domains";
import {portalManifest,appManifestResponse} from "./portal-pwa";

describe("business PWA identities",()=>{
 it("uses distinct names, portal entry and same-origin paths",()=>{
  const names=new Set<string>();
  for(const host of Object.keys(PORTALS)){
   const m=portalManifest(host)!;
   expect(m.start_url).toBe("/portal");
   expect(m.id).toBe("/portal");
   expect(m.scope).toBe("/");
   expect(m.display).toBe("standalone");
   expect(m.icons.every(i=>i.src.startsWith("/"))).toBe(true);
   names.add(m.name);
  }
  expect(names.size).toBe(4);
 });
 it("serves the appropriate manifest without shared caching",async()=>{
  const r=appManifestResponse(new Request("https://pos.kivoragh.shop/app-manifest.webmanifest"))!;
  expect(r.headers.get("content-type")).toContain("application/manifest+json");
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect((await r.json()).name).toBe("Kivora POS");
 });
 it("preserves existing customer manifest identity and ignores unrelated paths",()=>{
  for(const host of ["kivoragh.shop","www.kivoragh.shop","seller.kivoragh.shop.evil.test"]){
   expect(portalManifest(host)).toBeNull();
   expect(appManifestResponse(new Request("https://"+host+"/app-manifest.webmanifest"))?.headers.get("location")).toBe("/manifest.webmanifest");
  }
  expect(appManifestResponse(new Request("https://admin.kivoragh.shop/api/public/moolre-webhook"))).toBeNull();
 });
});
