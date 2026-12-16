import { describe, it, expect } from "bun:test";
import { isId, listWishlist, setWishlist, type Credentials } from "./api";
const owner="11111111-1111-4111-8111-111111111111";
const other="22222222-2222-4222-8222-222222222222";
const first="33333333-3333-4333-8333-333333333333";
const second="44444444-4444-4444-8444-444444444444";
const auth:Credentials={url:"https://example.invalid",key:"public",token:"test-token",userId:owner};
describe("account wishlist transport",()=>{
  it("reads all pages and scopes each request to the current user",async()=>{
    const urls:string[]=[];
    const mock=async(url:string,init?:RequestInit)=>{
      urls.push(String(url));expect((init?.headers as Record<string,string>).Authorization).toBe("Bearer test-token");
      const id=urls.length===1?first:urls.length===2?second:undefined;
      return new Response(JSON.stringify(id?[{user_id:owner,product_id:id}]:[]),{status:200});
    };
    expect(await listWishlist(auth,undefined,mock as unknown as typeof fetch)).toEqual([first,second]);
    expect(urls).toHaveLength(3);
    expect(urls.every(url=>url.includes("user_id=eq."+owner))).toBe(true);
    expect(urls[1]).toContain("product_id=gt."+first);
  });
  it("rejects another owner's returned row",async()=>{
    const mock=async()=>new Response(JSON.stringify([{user_id:other,product_id:first}]),{status:200});
    await expect(listWishlist(auth,undefined,mock as unknown as typeof fetch)).rejects.toThrow("Invalid wishlist response");
  });
  it("rejects repeated and unsorted IDs",async()=>{
    const mock=async()=>new Response(JSON.stringify([{user_id:owner,product_id:first},{user_id:owner,product_id:first}]),{status:200});
    await expect(listWishlist(auth,undefined,mock as unknown as typeof fetch)).rejects.toThrow("Invalid wishlist response");
  });
  it("inserts idempotently with no price, account data or update payload",async()=>{
    let called=false;
    const mock=async(url:string,init?:RequestInit)=>{
      called=true;expect(String(url)).toContain("on_conflict=user_id,product_id");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toEqual({user_id:owner,product_id:first});
      expect((init?.headers as Record<string,string>).Prefer).toContain("resolution=ignore-duplicates");
      return new Response(null,{status:201});
    };
    await setWishlist(auth,first,true,undefined,mock as unknown as typeof fetch);
    expect(called).toBe(true);
  });
  it("deletes only the selected product owned by the signed-in customer",async()=>{
    const mock=async(url:string,init?:RequestInit)=>{
      expect(String(url)).toContain("user_id=eq."+owner+"&product_id=eq."+first);
      expect(init?.method).toBe("DELETE");return new Response(null,{status:204});
    };
    await setWishlist(auth,first,false,undefined,mock as unknown as typeof fetch);
  });
  it("does not send invalid IDs or report denied writes as success",async()=>{
    let calls=0;
    const mock=async()=>{calls++;return new Response(null,{status:403});};
    expect(isId("invalid")).toBe(false);
    await expect(setWishlist(auth,"invalid",true,undefined,mock as unknown as typeof fetch)).rejects.toThrow();
    expect(calls).toBe(0);
    await expect(setWishlist(auth,first,true,undefined,mock as unknown as typeof fetch)).rejects.toThrow("Wishlist request failed");
    expect(calls).toBe(1);
  });
});
