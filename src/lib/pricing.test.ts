import {describe,it,expect} from "vitest";
import {validStorefrontPrice} from "./pricing";
const regular={price:200,regular_price:200,price_status:"regular",promotion_ends_at:null};
describe("storefront pricing response validation",()=>{
  it("accepts regular and discounted database prices",()=>{
    expect(validStorefrontPrice(regular)).toBe(true);
    expect(validStorefrontPrice({...regular,price:150,price_status:"promotion",promotion_ends_at:"2027-01-01T00:00:00Z"})).toBe(true);
    expect(validStorefrontPrice({...regular,price:0,regular_price:0})).toBe(true);
  });
  it("rejects missing and invalid amounts rather than coercing to zero",()=>{
    for(const price of [null,NaN,Infinity,-1,201])expect(validStorefrontPrice({...regular,price})).toBe(false);
    expect(validStorefrontPrice({...regular,regular_price:NaN})).toBe(false);
  });
  it("rejects conflicts and unknown statuses",()=>{
    for(const price_status of ["conflict","unknown"])expect(validStorefrontPrice({...regular,price_status})).toBe(false);
  });
  it("requires coherent discount and expiry metadata",()=>{
    expect(validStorefrontPrice({...regular,price:150})).toBe(false);
    expect(validStorefrontPrice({...regular,price:150,price_status:"promotion"})).toBe(false);
    expect(validStorefrontPrice({...regular,price:150,price_status:"promotion",promotion_ends_at:"invalid"})).toBe(false);
  });
});
