import { describe,it,expect } from "vitest";
import { classifyCodDenial } from "./cod-notice";
describe("COD customer notices",()=>{
 it("maps minimum separately from maximum exposure",()=>{
  expect(classifyCodDenial("COD_LIMIT_MINIMUM:10.00")).toEqual({kind:"minimum",limit:10});
 });
 it("maps amount and active limits",()=>{
  expect(classifyCodDenial("Combined checkout exceeds your COD limit of GHS 200")).toEqual({kind:"amount",limit:200});
  expect(classifyCodDenial("COD_LIMIT_AMOUNT:500.00")).toEqual({kind:"amount",limit:500});
  expect(classifyCodDenial("You have reached your active COD purchase limit")).toEqual({kind:"active"});
 });
 it("maps account restrictions",()=>{
  expect(classifyCodDenial("COD unavailable. Please pay online")).toEqual({kind:"restricted"});
  expect(classifyCodDenial("Resolve your outstanding order issue before using COD")).toEqual({kind:"issue"});
 });
 it("does not classify uncertain order or payment failures",()=>{
  expect(classifyCodDenial("Order requires support review. Do not pay again.")).toBeNull();
  expect(classifyCodDenial("network timeout")).toBeNull();
 });
});
