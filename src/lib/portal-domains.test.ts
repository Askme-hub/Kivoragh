import { describe, expect, it } from "vitest";
import { PORTALS, portalForHost, portalHomeRedirect, portalPageRedirect, canonicalSellerPage } from "./portal-domains";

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

describe("canonical seller pages",()=>{
  it("redirects customer-host seller documents and deep links to the seller host",()=>{
    for(const host of ["kivoragh.shop","www.kivoragh.shop"]){
      for(const method of ["GET","HEAD"]){
        for(const path of ["/seller","/seller/","/seller/orders?status=paid","/seller/pos","/seller/products/new"]){
          const response=portalPageRedirect(new Request("https://"+host+path,{method,headers:{accept:"text/html"}}));
          expect(response?.status).toBe(302);
          expect(response?.headers.get("location")).toBe("https://seller.kivoragh.shop"+path);
          expect(response?.headers.get("cache-control")).toBe("no-store");
        }
      }
    }
  });
  it("uses the same canonical destination for client navigation, including query and fragment",()=>{
    expect(canonicalSellerPage("kivoragh.shop","/seller/orders","?status=paid","details")).toBe("https://seller.kivoragh.shop/seller/orders?status=paid#details");
    expect(new URL(canonicalSellerPage("kivoragh.shop","/seller//evil.example")!).hostname).toBe("seller.kivoragh.shop");
  });
  it("preserves customer pages, callbacks, public shops, and existing staff routes",()=>{
    for(const path of ["/","/account","/checkout","/payment/callback","/subscription/callback","/~oauth/callback","/api/public/moolre-webhook","/staff-invite","/staff-pos","/pos-scanner","/shop/seller","/sellers","/sellerish","/admin"]){
      expect(portalPageRedirect(new Request("https://kivoragh.shop"+path,{headers:{accept:"text/html"}}))).toBeNull();
    }
  });
  it("does not redirect non-document traffic, mutations, development, aliases or the intended seller portal",()=>{
    expect(portalPageRedirect(new Request("https://kivoragh.shop/seller",{method:"POST",headers:{accept:"text/html"}}))).toBeNull();
    expect(portalPageRedirect(new Request("https://kivoragh.shop/seller",{headers:{accept:"application/json"}}))).toBeNull();
    for(const host of ["seller.kivoragh.shop","localhost","kivoragh.lovable.app","edwam.shop","tobiton.shop","kivoragh.shop.example.com"]){
      expect(portalPageRedirect(new Request("https://"+host+"/seller",{headers:{accept:"text/html"}}))).toBeNull();
      expect(canonicalSellerPage(host,"/seller")).toBeNull();
    }
    expect(portalPageRedirect(new Request("https://pos.kivoragh.shop/seller/pos",{headers:{accept:"text/html"}}))).toBeNull();
    expect(portalPageRedirect(new Request("https://admin.kivoragh.shop/seller",{headers:{accept:"text/html"}}))?.headers.get("location")).toBe("/portal");
  });
});
