import {expect,test} from "bun:test";
import {readCheckoutDelivery,checkoutDeliveryMessage} from "./read";
import {BACKEND_PUBLIC_KEY,BACKEND_URL} from "../config";
import {quoteDoor,quotePickup} from "./model";
const user="12345678-1234-1234-1234-123456789012",seller="22345678-1234-1234-1234-123456789012",product="32345678-1234-1234-1234-123456789012";
const session={user:{id:user},access_token:"test-signed-in-session"};
const data:Record<string,unknown[]>={
 seller_profiles:[{user_id:seller,shop_name:"Shop",door_delivery_fee:"15.00",pickup_enabled:true,pickup_station:"Shop counter",pickup_region:"Western North",pickup_fee:"3.00"}],
 seller_regional_delivery:[{seller_id:seller,region:"Western North",delivery_enabled:true,delivery_fee:"12.50",delivery_days:2,cod_enabled:false}],
 storefront_product_prices:[{id:product,seller_id:seller,product_type:"marketplace"}],
 delivery_zones:[{fee:20,regions:["Western North"]}],
};
function fixture(overrides:Record<string,unknown[]>={},refuse?:string,incomplete?:string){
 const requests:{url:string;headers:Headers;method:string|undefined}[]=[];
 const fetcher=(async(input:RequestInfo|URL,init?:RequestInit)=>{
  const url=String(input),headers=new Headers(init?.headers);
  requests.push({url,headers,method:init?.method});
  const table=url.split("/rest/v1/")[1]?.split("?")[0]??"";
  if(table===refuse)return new Response("unauthorized",{status:403});
  const rows=overrides[table]??data[table]??[];
  return new Response(JSON.stringify(rows),{status:200,headers:{"Content-Type":"application/json","Content-Range":rows.length?"0-"+(rows.length-1)+"/"+(rows.length+(table===incomplete?1:0)):"*/0"}});
 }) as typeof fetch;
 return {fetcher,requests};
}
test("checkout delivery uses the signed-in token, never the anonymous key as bearer",async()=>{
 const {fetcher,requests}=fixture();
 const result=await readCheckoutDelivery(user,session,seller,[product],undefined,fetcher);
 expect(requests).toHaveLength(4);
 for(const req of requests){
  expect(req.url.startsWith(BACKEND_URL+"/rest/v1/")).toBe(true);
  expect(req.headers.get("authorization")).toBe("Bearer "+session.access_token);
  expect(req.headers.get("apikey")).toBe(BACKEND_PUBLIC_KEY);
  expect(req.method).toBe("GET");
 }
 expect(requests.find(r=>r.url.includes("/seller_profiles?"))?.url).toContain("status=eq.approved");
 expect(result.seller.pickup_fee).toBe(3);
 expect(quoteDoor(result,"Western North",Date.parse("2026-12-16T00:00:00Z"))).toEqual({kind:"ready",fee:12.5,date:"2026-12-18"});
 expect(quotePickup(result)).toEqual({kind:"ready",fee:3,date:null});
});
test("session mismatch, missing session and public bearer fail before any network request",async()=>{
 const {fetcher,requests}=fixture();
 await expect(readCheckoutDelivery(user,null,seller,[product],undefined,fetcher)).rejects.toThrow("Sign in again");
 await expect(readCheckoutDelivery(user,{...session,user:{id:seller}},seller,[product],undefined,fetcher)).rejects.toThrow("Sign in again");
 await expect(readCheckoutDelivery(user,{...session,access_token:BACKEND_PUBLIC_KEY},seller,[product],undefined,fetcher)).rejects.toThrow("Sign in again");
 expect(requests).toHaveLength(0);
});
test("403 seller permission denial produces an actionable message; no anonymous retry",async()=>{
 const {fetcher,requests}=fixture({},"seller_profiles");
 try{await readCheckoutDelivery(user,session,seller,[product],undefined,fetcher);throw Error("Expected denial");}
 catch(e){expect(checkoutDeliveryMessage(e)).toContain("signed-in account");}
 expect(requests.every(r=>r.headers.get("authorization")==="Bearer "+session.access_token)).toBe(true);
});
test("incomplete or foreign seller data cannot activate checkout",async()=>{
 const missing=fixture({},"","seller_regional_delivery");
 await expect(readCheckoutDelivery(user,session,seller,[product],undefined,missing.fetcher)).rejects.toThrow("Incomplete");
 const foreign=fixture({storefront_product_prices:[{id:product,seller_id:user,product_type:"marketplace"}]});
 await expect(readCheckoutDelivery(user,session,seller,[product],undefined,foreign.fetcher)).rejects.toThrow("Product or seller changed");
});
test("an empty verified regional rate list can use the live zone fee",async()=>{
 const {fetcher}=fixture({seller_regional_delivery:[]});
 const result=await readCheckoutDelivery(user,session,seller,[product],undefined,fetcher);
 expect(quoteDoor(result,"Western North",Date.now())).toEqual({kind:"ready",fee:20,date:null});
});
test("cancelled checkout doesn't publish stale delivery data",async()=>{
 const controller=new AbortController();
 const {fetcher,requests}=fixture();
 controller.abort();
 await expect(readCheckoutDelivery(user,session,seller,[product],controller.signal,fetcher)).rejects.toThrow("cancelled");
 expect(requests).toHaveLength(0);
});
test("a stalled fetch can be cancelled without waiting for a network response",async()=>{
 const controller=new AbortController();
 const stalled=(()=>new Promise<Response>(()=>{})) as typeof fetch;
 const pending=readCheckoutDelivery(user,session,seller,[product],controller.signal,stalled);
 controller.abort();
 await expect(pending).rejects.toThrow("cancelled");
});
