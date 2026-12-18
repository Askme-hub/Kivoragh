import {expect,test} from "bun:test";
import {isTerminal,parseAttempt,parseCollectionAvailability,parseCollectionReceipt,parseAvailability,parseQuote,quoteKey,type NativeQuote} from "./model";
const id="12345678-1234-4234-8234-123456789012";
const attempt={id,state:"prompt",amount:40,channel:"MTN",otp_remaining:3,order_id:null};
test("server payment states must be valid and bound to the returned order",()=>{
 expect(parseAttempt(attempt).state).toBe("prompt");
 expect(()=>parseAttempt({...attempt,state:"paid"})).toThrow();
 expect(()=>parseAttempt({...attempt,state:"paid",order_id:"bad"})).toThrow();
 expect(parseAttempt({...attempt,state:"paid",order_id:id}).state).toBe("paid");
 expect(isTerminal(parseAttempt({...attempt,state:"review"}))).toBe(false);
 expect(()=>parseAttempt({...attempt,amount:-1})).toThrow();
});
test("payment release gate fails closed and verified phones are validated",()=>{
 expect(parseAvailability({ready:true,enabled:false,phone:null,attempt:null}).enabled).toBe(false);
 expect(()=>parseAvailability({ready:false,enabled:true,phone:null,attempt:null})).toThrow();
 expect(()=>parseAvailability({ready:true,enabled:true,phone:"bad",attempt:null})).toThrow();
});
test("authoritative total must match and stale quote keys change",()=>{
 expect(parseQuote({total:35,shipping:5,date:null},35)).toEqual({total:35,shipping:5,date:null});
 expect(()=>parseQuote({total:36,shipping:5,date:null},35)).toThrow();
 expect(()=>parseQuote({total:35,shipping:36,date:null},35)).toThrow();
 const q:NativeQuote={address_id:id,address_updated_at:"2026-12-16T00:00:00Z",method:"door",pickup_station:null,items:[{product_id:id,qty:1,price:30}],expected_total:35};
 expect(quoteKey(q)).not.toEqual(quoteKey({...q,address_updated_at:"2026-12-17T00:00:00Z"}));
 expect(quoteKey(q)).not.toEqual(quoteKey({...q,expected_total:36}));
});

test("legacy or malformed payment gates cannot authorize a live test",()=>{
 const r={ready:true,enabled:true,phone:"233241234567",attempt:null};
 expect(parseAvailability(r).enabled).toBe(false);
 expect(parseAvailability({...r,pilot_limit:20}).enabled).toBe(true);
 expect(parseAvailability({...r,pilot_limit:101}).enabled).toBe(false);
 expect(parseAvailability({...r,pilot_limit:0}).enabled).toBe(false);
});
test("cash policy is informational and malformed policy is refused",()=>{
 const quote={total:35,shipping:5,date:null};
 expect(parseQuote({...quote,cod:{status:"precheck_passed",reason:"Checks passed"}},35).cod?.status).toBe("precheck_passed");
 expect(()=>parseQuote({...quote,cod:{status:"approved",reason:"approved"}},35)).toThrow();
});

test("collection availability defaults disabled on an older server and validates receipt",()=>{
 const base={ready:true,enabled:true,limit:20,receipt:null};
 expect(parseCollectionAvailability(undefined).enabled).toBe(false);
 expect(parseCollectionAvailability(base).enabled).toBe(true);
 expect(parseCollectionAvailability({...base,limit:101}).enabled).toBe(false);
 const receipt={order_id:id,order_number:"KV123",amount:20};
 expect(parseCollectionReceipt(receipt)).toEqual(receipt);
 expect(parseCollectionAvailability({...base,receipt}).enabled).toBe(false);
 expect(()=>parseCollectionReceipt({...receipt,amount:-1})).toThrow();
 expect(()=>parseCollectionReceipt({...receipt,order_id:"invalid"})).toThrow();
});
