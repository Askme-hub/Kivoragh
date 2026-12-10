import {describe,it,expect} from "vitest";
import {matchingPurchasedIds} from "./instant-cart-reconcile";
const line={product_id:"p",seller_id:"s",qty:2,price:10};
const item=(id:string,qty=2,price=10,sellerId="s")=>({product:{id,price,sellerId},qty});
describe("verified instant cart matching",()=>{
 it("removes only exact purchased lines",()=>expect(matchingPurchasedIds([item("p"),item("other")],[line])).toEqual(["p"]));
 it("keeps changed quantities",()=>expect(matchingPurchasedIds([item("p",3)],[line])).toEqual([]));
 it("keeps changed prices and sellers",()=>expect(matchingPurchasedIds([item("p",2,11),item("p",2,10,"other")],[line])).toEqual([]));
 it("rejects duplicate purchase lines",()=>expect(()=>matchingPurchasedIds([item("p")],[line,line])).toThrow());
 it("keeps an empty cart unchanged",()=>expect(matchingPurchasedIds([],[line])).toEqual([]));
});
