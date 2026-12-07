import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PORTALS } from "./portal-domains";
import { manifestForHost, portalPwaResponse } from "./portal-pwa";

describe("independent business PWA identities",()=>{
  it("preserves the existing customer manifest exactly, including the installed app id",()=>{
    const expected=JSON.parse(readFileSync(new URL("../../public/manifest.webmanifest",import.meta.url),"utf8"));
    expect(manifestForHost("kivoragh.shop")).toEqual(expected);
    expect(manifestForHost("www.kivoragh.shop")).toEqual(expected);
    expect(manifestForHost("seller.kivoragh.shop.example.org")).toEqual(expected);
  });
  it("serves distinct business names, own-origin launch paths, and manifest MIME type",async()=>{
    const names=new Set<string>();
    for(const host of Object.keys(PORTALS)){
      const response=portalPwaResponse(new Request("https://"+host+"/app-manifest.webmanifest"))!;
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("application/manifest+json");
      expect(response.headers.get("cache-control")).toBe("no-store");
      const manifest=await response.json();
      names.add(manifest.name);
      expect(manifest.start_url).toBe("/portal");
      expect(manifest.id).toBe("/");
      expect(manifest.scope).toBe("/");
      expect(manifest.display).toBe("standalone");
      expect(manifest.icons.map((i:{sizes:string})=>i.sizes)).toEqual(["192x192","512x512"]);
      expect(new URL(manifest.start_url,"https://"+host).hostname).toBe(host);
    }
    expect(names.size).toBe(4);
  });
  it("serves distinct real PNG assets with the declared dimensions",async()=>{
    const signatures=new Set<string>();
    for(const host of Object.keys(PORTALS)){
      for(const size of [192,512]){
        const response=portalPwaResponse(new Request("https://"+host+"/app-icon.png?size="+size))!;
        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe("image/png");
        const buffer=await response.arrayBuffer();
        const view=new DataView(buffer);
        expect(view.getUint32(0)).toBe(0x89504e47);
        expect(view.getUint32(16)).toBe(size);
        expect(view.getUint32(20)).toBe(size);
        signatures.add(Array.from(new Uint8Array(buffer)).join(","));
      }
    }
    expect(signatures.size).toBe(8);
  });
  it("leaves login, payments, webhooks, scanner and normal routes alone",()=>{
    for(const path of ["/","/portal","/login","/~oauth/callback","/staff-invite","/pos-scanner","/payment/success","/api/public/moolre-webhook","/sw.js","/portal-sw.js"]){
      expect(portalPwaResponse(new Request("https://seller.kivoragh.shop"+path))).toBeNull();
    }
    expect(portalPwaResponse(new Request("https://seller.kivoragh.shop/app-manifest.webmanifest",{method:"POST"}))?.status).toBe(405);
    expect(portalPwaResponse(new Request("https://seller.kivoragh.shop/app-manifest.webmanifest",{method:"HEAD"}))?.body).toBeNull();
  });
});
