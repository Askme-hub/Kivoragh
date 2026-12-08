import { describe, expect, it } from "vitest";
import { PORTALS, portalForHost, portalHomeRedirect, canonicalBusinessPage, portalPageRedirect } from "./portal-domains";

describe("portal host routing",()=>{
  it("matches only the four exact business hostnames",()=>{
    for(const host of Object.keys(PORTALS)){
      expect(portalForHost(host)).not.toBeNull();
      expect(portalForHost(host.toUpperCase())).not.toBeNull();
      expect(portalForHost(host+".example.com")).toBeNull();
    }
    for(const host of ["kivoragh.shop","www.kivoragh.shop","localhost","kivoragh.lovable.app","constructor","__proto__"])expect(portalForHost(host)).toBeNull();
  });
  it("redirects portal home only, using a relative non-cacheable destination",()=>{
    for(const host of Object.keys(PORTALS)){
      for(const method of ["GET","HEAD"]){
        const response=portalHomeRedirect(new Request("https://"+host+"/",{method}));
        expect(response?.status).toBe(302);
        expect(response?.headers.get("location")).toBe("/portal");
        expect(response?.headers.get("cache-control")).toBe("no-store");
      }
    }
  });
  it("preserves marketplace, callbacks, payment, invites, scanners, API and non-GET traffic",()=>{
    expect(portalHomeRedirect(new Request("https://kivoragh.shop/"))).toBeNull();
    for(const path of ["/?code=test","/?ref=abc","/portal","/login","/~oauth/callback","/reset-password","/staff-invite","/staff-pos?store=test","/pos-scanner","/api/public/mobile-auth","/payment/success","/seller/orders","/admin"]){
      expect(portalHomeRedirect(new Request("https://seller.kivoragh.shop"+path))).toBeNull();
    }
    expect(portalHomeRedirect(new Request("https://seller.kivoragh.shop/",{method:"POST"}))).toBeNull();
  });
});

describe("canonical production business routing",()=>{
 it("routes marketplace business paths to assigned hosts",()=>{
  expect(canonicalBusinessPage("kivoragh.shop","/seller/orders","?page=2")).toBe("https://seller.kivoragh.shop/seller/orders?page=2");
  expect(canonicalBusinessPage("www.kivoragh.shop","/admin")).toBe("https://admin.kivoragh.shop/admin");
 });
 it("preserves guest scanner, invites, preview and ordinary storefront",()=>{
  for(const path of ["/pos-scanner","/staff-invite","/sellerish","/administer","/checkout"])expect(canonicalBusinessPage("kivoragh.shop",path)).toBeNull();
  expect(canonicalBusinessPage("localhost","/seller")).toBeNull();
  expect(canonicalBusinessPage("seller.kivoragh.shop","/seller")).toBeNull();
 });
 it("redirects document requests but not POST",()=>{
  const url="https://kivoragh.shop/admin";
  expect(portalPageRedirect(new Request(url,{headers:{accept:"text/html"}}))?.headers.get("location")).toBe("https://admin.kivoragh.shop/admin");
  expect(portalPageRedirect(new Request(url,{method:"POST",headers:{accept:"text/html"}}))).toBeNull();
 });
});
