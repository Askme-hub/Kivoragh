import {describe,it,expect,vi} from "vitest";
import {createRatingBatcher} from "./rating-batcher";
describe("product rating batcher",()=>{
  it("deduplicates simultaneous requests and returns null for unreviewed products",async()=>{
    const fetch=vi.fn(async(ids:string[])=>ids.filter(id=>id==="a").map(product_id=>({product_id,average_rating:4.5,review_count:12})));
    const load=createRatingBatcher(fetch);
    expect(await Promise.all([load("a"),load("b"),load("a")])).toEqual([{avg:4.5,count:12},null,{avg:4.5,count:12}]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(["a","b"]);
  });
  it("splits large batches at the database limit",async()=>{
    const fetch=vi.fn(async(ids:string[])=>ids.map(product_id=>({product_id,average_rating:5,review_count:1})));
    const load=createRatingBatcher(fetch);
    const results=await Promise.all(Array.from({length:205},(_,i)=>load(String(i))));
    expect(results).toHaveLength(205);
    expect(fetch.mock.calls.map(c=>c[0].length)).toEqual([100,100,5]);
  });
  it("rejects an invalid response rather than displaying incorrect ratings",async()=>{
    const load=createRatingBatcher(async()=>[{product_id:"a",average_rating:8,review_count:1}]);
    await expect(load("a")).rejects.toThrow("Invalid product rating response");
  });
  it("recovers after a failed request",async()=>{
    const fetch=vi.fn(async(ids:string[])=>ids.map(product_id=>({product_id,average_rating:4,review_count:2})));
    fetch.mockRejectedValueOnce(new Error("offline"));
    const load=createRatingBatcher(fetch);
    await expect(load("a")).rejects.toThrow("offline");
    await expect(load("a")).resolves.toEqual({avg:4,count:2});
  });
});
