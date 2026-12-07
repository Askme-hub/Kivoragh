import { describe, expect, it } from "vitest";
import { PORTALS, portalForHost, portalHomeRedirect } from "./portal-domains";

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
