import {describe,it,expect} from "vitest";
import {isRecoverableMoolreOrder,recoveryResponse} from "./mobile-payment-recovery";
describe("mobile Moolre recovery",()=>{
 it("accepts only the existing online Moolre reference format",()=>{
 const valid={payment_method:"online",payment_reference:"KV-123456abcdef-1796383469000"};
 expect(isRecoverableMoolreOrder(valid)).toBe(true);
 for(const payment_reference of [null,"","KV-other","paystack_123","KV-123456abcdef-1796383469000-extra"])expect(isRecoverableMoolreOrder({...valid,payment_reference})).toBe(false);
 expect(isRecoverableMoolreOrder({...valid,payment_method:"cod"})).toBe(false);
 });
 it("keeps unknown status pending, not paid or retryable",()=>{
 for(const state of [undefined,null,"unknown",1,"success"])expect(recoveryResponse(state).status).toBe("pending");
 expect(recoveryResponse("review").message).toContain("Do not pay again");
 expect(recoveryResponse("failed").message).toContain("Check the order");
 expect(recoveryResponse("paid").status).toBe("paid");
 });
});
