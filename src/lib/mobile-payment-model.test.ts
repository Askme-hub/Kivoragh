import {describe,expect,it} from "vitest";
import {Input,isTerminal,paymentReference,sameMoney,verifiedFailure,verifiedPhone,pilotLimit} from "./mobile-payment-model";
const id="12345678-1234-4234-8234-123456789012";
const quote={address_id:id,address_updated_at:"2026-12-16T00:00:00Z",method:"door",pickup_station:null,items:[{product_id:id,qty:1,price:30}],expected_total:35};
describe("mobile payment boundary",()=>{
 it("accepts only the intended tightly scoped start payload",()=>{
  expect(Input.safeParse({action:"start",quote,request_key:id,channel:"MTN"}).success).toBe(true);
  for(const extra of [{payer:"233241234567"},{user_id:id},{amount:1},{order_id:id}])expect(Input.safeParse({action:"start",quote,request_key:id,channel:"MTN",...extra}).success).toBe(false);
 });
 it("rejects invalid quantities, prices, and codes",()=>{
  expect(Input.safeParse({action:"quote",quote:{...quote,items:[{...quote.items[0],qty:100}]}}).success).toBe(false);
  expect(Input.safeParse({action:"quote",quote:{...quote,expected_total:0}}).success).toBe(false);
  expect(Input.safeParse({action:"quote",quote:{...quote,expected_total:0.001}}).success).toBe(false);
  expect(Input.safeParse({action:"otp",attempt_id:id,code:"bad"}).success).toBe(false);
  expect(Input.safeParse({action:"acknowledge",attempt_id:id}).success).toBe(true);
  expect(Input.safeParse({action:"acknowledge",attempt_id:id,state:"paid"}).success).toBe(false);
 });
 it("keeps uncertain requests active and uses an immutable dedicated reference",()=>{
  expect(paymentReference(id)).toBe("KV-MOB-"+id.replaceAll("-",""));
  for(const s of ["preparing","collecting","otp","otp_submitting","prompt","review"])expect(isTerminal(s)).toBe(false);
  expect(isTerminal("paid")).toBe(true);
 });
 it("only accepts verified Ghana numbers",()=>{
  expect(verifiedPhone("233241234567","2026-12-01T00:00:00Z")).toBe("233241234567");
  expect(verifiedPhone("233241234567",null)).toBeNull();
  expect(verifiedPhone("233241234567","not a date")).toBeNull();
  expect(verifiedPhone("0241234567","2026-12-01T00:00:00Z")).toBeNull();
 });
 it("a failed status is definitive only for the exact reference and amount",()=>{
  expect(verifiedFailure({txstatus:2,externalref:"ref",amount:35},"ref",35)).toBe(true);
  expect(verifiedFailure({txstatus:2,externalref:"other",amount:35},"ref",35)).toBe(false);
  expect(verifiedFailure({txstatus:2,externalref:"ref",amount:34},"ref",35)).toBe(false);
  expect(verifiedFailure({txstatus:0,externalref:"ref",amount:35},"ref",35)).toBe(false);
  expect(sameMoney(NaN,0)).toBe(false);
 });
});

describe("restricted live pilot",()=>{
 const now=Date.parse("2026-12-16T10:30:00Z");
 const config={enabled:true,pilot_user_id:id,pilot_max_total:20,pilot_started_at:"2026-12-16T10:00:00Z",pilot_expires_at:"2026-12-16T12:00:00Z"};
 it("only permits the explicitly selected account within a bounded window",()=>{
   expect(pilotLimit(config,id,now)).toBe(20);
   expect(pilotLimit(config,"other-account",now)).toBeNull();
   expect(pilotLimit({enabled:true},id,now)).toBeNull();
   expect(pilotLimit({...config,enabled:false},id,now)).toBeNull();
   expect(pilotLimit({...config,pilot_user_id:null},id,now)).toBeNull();
   expect(pilotLimit(config,id,now-4_000_000)).toBeNull();
   expect(pilotLimit(config,id,Date.parse(config.pilot_expires_at))).toBeNull();
   expect(pilotLimit({...config,pilot_expires_at:"2026-12-16T13:00:00Z"},id,now)).toBeNull();
 });
 it("rejects invalid or excessive limits",()=>{
   for(const cap of [null,true,"",0,-1,101,Infinity,NaN,0.001])expect(pilotLimit({...config,pilot_max_total:cap},id,now)).toBeNull();
 });
});

it("accepts only seller-shop collection with a request key and no identity override",()=>{
 const q={...quote,method:"pickup",pickup_station:"Seller shop"};
 expect(Input.safeParse({action:"collection_place",quote:q,request_key:id}).success).toBe(true);
 expect(Input.safeParse({action:"collection_place",quote,request_key:id}).success).toBe(false);
 expect(Input.safeParse({action:"collection_place",quote:{...q,pickup_station:null},request_key:id}).success).toBe(false);
 expect(Input.safeParse({action:"collection_place",quote:q,request_key:id,user_id:id}).success).toBe(false);
 expect(Input.safeParse({action:"collection_acknowledge",order_id:id}).success).toBe(true);
 expect(Input.safeParse({action:"collection_acknowledge",order_id:id,paid:true}).success).toBe(false);
});
