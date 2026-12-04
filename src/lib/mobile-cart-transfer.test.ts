import {describe,it,expect} from "vitest";
import {CART_PREFIX,parseCartHash} from "./mobile-cart-transfer";
const id="12345678-1234-1234-1234-123456789abc";
const encode=(value:unknown)=>CART_PREFIX+encodeURIComponent(JSON.stringify(value));
describe("mobile cart transfer",()=>{
 it("accepts only product IDs and bounded quantities",()=>expect(parseCartHash(encode([[id,2]]))).toEqual([{id,qty:2}]));
 it("rejects invalid, empty, oversized and duplicate carts",()=>{
  for(const value of [[],[[id,0]],[[id,-1]],[[id,100]],[[id,1.5]],[[id,"2"]],[[id,1],[id.toUpperCase(),2]],[["not-uuid",1]],[[id,1,0]],Array.from({length:41},(_,i)=>[id.slice(0,-2)+i.toString(16).padStart(2,"0"),1]),{id,qty:1}])expect(parseCartHash(encode(value))).toBeNull();
 });
 it("rejects malformed encoding and unrelated fragments",()=>{
  expect(parseCartHash(CART_PREFIX+"%invalid")).toBeNull();
  expect(parseCartHash("#other")).toBeNull();
  expect(parseCartHash(CART_PREFIX+"a".repeat(4097))).toBeNull();
 });
});
