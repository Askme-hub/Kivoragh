import {expect,test} from "bun:test";
import {checkoutCart,estimatedTotal,quoteDoor,quotePickup,usableAddress,type DeliveryData,type Rate} from "./model";
import type {Product} from "../catalog/pricing";
import type {Address} from "../account/model";

const user="12345678-1234-1234-1234-123456789012",seller="22345678-1234-1234-1234-123456789012",id="32345678-1234-1234-1234-123456789012",id2="42345678-1234-1234-1234-123456789012";
const now=Date.parse("2026-12-31T23:59:00Z");
const product:Product={id,name:"Test product",sellerId:seller,price:23.55,regularPrice:23.55,priceStatus:"regular",image:"",images:[],stock:2,productType:"marketplace"};
const line={product,qty:2};
const live=new Map([[id,product]]);
const rate:Rate={seller_id:seller,region:"Western North",delivery_enabled:true,delivery_fee:17.5,delivery_days:2,cod_enabled:false};
const data:DeliveryData={seller:{user_id:seller,shop_name:"Test shop",door_delivery_fee:31,pickup_enabled:true,pickup_station:"Test shop counter",pickup_region:"Western North",pickup_fee:3},rates:[rate],zones:[{fee:35,regions:["Western North"]}]};
const address:Address={id:id2,user_id:user,label:"Home",full_name:"Test Customer",phone:"0241234567",region:"Western North",city:"Wiawso",address:"Test House",notes:null,delivery_type:"door",is_default:true,latitude:null,longitude:null,pickup_station:null,updated_at:"2026-12-01T00:00:00Z"};

test("a single seller basket uses fresh prices, not snapshots",()=>{
  expect(checkoutCart([{...line,product:{...product,price:1,regularPrice:1}}],live,true,user,now)).toMatchObject({ok:true,subtotal:47.1,sellerId:seller});
});
test("missing or unconfirmed prices, stock and a changed food classification block review",()=>{
  expect(checkoutCart([line],live,false,user,now).ok).toBe(false);
  expect(checkoutCart([line],new Map(),true,user,now).ok).toBe(false);
  expect(checkoutCart([{...line,qty:3}],live,true,user,now).ok).toBe(false);
  expect(checkoutCart([line],new Map([[id,{...product,productType:"food"}]]),true,user,now).ok).toBe(false);
});
test("unknown, own and multiple seller baskets fail closed",()=>{
  expect(checkoutCart([line],new Map([[id,{...product,sellerId:undefined}]]),true,user,now).ok).toBe(false);
  expect(checkoutCart([line],live,true,seller,now).ok).toBe(false);
  const second={...product,id:id2,sellerId:user};
  expect(checkoutCart([line,{product:second,qty:1}],new Map([[id,product],[id2,second]]),true,id2,now).ok).toBe(false);
});
test("configured delivery follows the seller's fee and Ghana date across year boundary",()=>{
  expect(quoteDoor(data,"Western North",now)).toEqual({kind:"ready",fee:17.5,date:"2027-01-02"});
  expect(quoteDoor(data,"Ashanti",now).kind).toBe("unavailable");
  expect(quoteDoor({...data,rates:[{...rate,delivery_enabled:false}]},"Western North",now).kind).toBe("unavailable");
});
test("invalid and duplicate regional rates never yield a fee",()=>{
  for(const rates of [[{...rate,delivery_fee:-1}],[{...rate,delivery_days:0}],[{...rate,seller_id:user}],[rate,rate]])expect(quoteDoor({...data,rates},"Western North",now).kind).toBe("unavailable");
});
test("legacy delivery uses max of actual seller and zone rates and never guesses a date",()=>{
  expect(quoteDoor({...data,rates:[]},"Western North",now)).toEqual({kind:"ready",fee:35,date:null});
  expect(quoteDoor({...data,rates:[],seller:{...data.seller,door_delivery_fee:40}},"Western North",now)).toEqual({kind:"ready",fee:40,date:null});
  expect(quoteDoor({...data,rates:[],zones:[]},"Western North",now).kind).toBe("unavailable");
});
test("shop pickup only uses enabled seller shop and verified fee",()=>{
  expect(quotePickup(data)).toEqual({kind:"ready",fee:3,date:null});
  expect(quotePickup({...data,seller:{...data.seller,pickup_enabled:false}}).kind).toBe("unavailable");
  expect(quotePickup({...data,seller:{...data.seller,pickup_station:null}}).kind).toBe("unavailable");
  expect(quotePickup({...data,seller:{...data.seller,pickup_fee:-3}}).kind).toBe("unavailable");
});
test("customer contact requires an owned valid door address, never an archived station",()=>{
  expect(usableAddress(address,user)).toBe(true);
  expect(usableAddress({...address,user_id:seller},user)).toBe(false);
  expect(usableAddress({...address,delivery_type:"pickup"},user)).toBe(false);
  expect(usableAddress({...address,phone:"bad"},user)).toBe(false);
});
test("estimated totals keep exact pesewas",()=>{
  expect(estimatedTotal(47.1,17.5)).toBe(64.6);
  expect(estimatedTotal(0.1,0.2)).toBe(0.3);
  expect(estimatedTotal(0,-1)).toBeNull();
  expect(estimatedTotal(NaN,0)).toBeNull();
});
