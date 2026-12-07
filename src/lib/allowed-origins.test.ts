import {describe,it,expect} from "vitest";
import {isAllowedAppOrigin,isAllowedSubscriptionOrigin} from "./allowed-origins";
describe("seller subscription return origins",()=>{
 it("allows exact seller HTTPS origin for seller billing only",()=>{
  expect(isAllowedSubscriptionOrigin("https://seller.kivoragh.shop")).toBe(true);
  expect(isAllowedAppOrigin("https://seller.kivoragh.shop")).toBe(false);
  expect(isAllowedSubscriptionOrigin("https://kivoragh.shop")).toBe(true);
 });
 it("rejects unrelated portals, impersonation and non-origin inputs",()=>{
  for(const origin of ["https://admin.kivoragh.shop","https://pos.kivoragh.shop","https://pickup.kivoragh.shop","https://seller.kivoragh.shop.evil.example","http://seller.kivoragh.shop","https://seller.kivoragh.shop:8443","https://seller.kivoragh.shop/evil","https://seller.kivoragh.shop?foo=bar","https://seller.kivoragh.shop@evil.example"])expect(isAllowedSubscriptionOrigin(origin)).toBe(false);
 });
});