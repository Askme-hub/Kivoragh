import {describe,it,expect} from "vitest";
import {areaEnabled,dineInMenuUrl,validTableDetails,validTableToken} from "./dine-in";
const token="12345678-1234-4234-8234-123456789012";
describe("dining QR menu",()=>{
 it("uses Kivora's official origin and encodes the shop path",()=>{
  const url=new URL(dineInMenuUrl("shop name",token));
  expect(url.origin).toBe("https://kivoragh.shop");
  expect(url.pathname).toBe("/shop/shop%20name");
  expect(url.searchParams.get("menu")).toBe("true");
  expect(url.searchParams.get("table")).toBe(token);
  expect(()=>dineInMenuUrl("shop","invalid")).toThrow();
  expect(validTableToken("1")).toBe(false);
 });
 it("validates labels, zones and table availability",()=>{
  expect(validTableDetails("Table 12","outdoor","Garden")).toBe(true);
  expect(validTableDetails(" ","indoor","")).toBe(false);
  expect(validTableDetails("Table 1","door","")).toBe(false);
  expect(validTableDetails("Table\n1","indoor","")).toBe(false);
  expect(areaEnabled({indoor_enabled:true,outdoor_enabled:false},"outdoor")).toBe(false);
 });
});
