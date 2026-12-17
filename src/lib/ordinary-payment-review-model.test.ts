import {describe,expect,it} from "vitest";
import {ordinaryMoolreReference,classifyOrdinaryStatus} from "./ordinary-payment-review-model";
const id="12345678-1234-4234-8234-123456789012",ref="KV-123456781234-12345678";
describe("ordinary cancelled payment review",()=>{
 it("only routes known ordinary references to Moolre",()=>{
   expect(ordinaryMoolreReference(id,ref)).toBe(true);
   for(const r of ["KVG-PAY-123456","KV-MOB-123456781234","KV-123456781235-12345678","KV-123456781234-other","legacy"])expect(ordinaryMoolreReference(id,r)).toBe(false);
 });
 it("requires exact reference and amount for definitive failure or collection",()=>{
   expect(classifyOrdinaryStatus({txstatus:2,externalref:ref,amount:20},ref,20)).toBe("provider_failed");
   expect(classifyOrdinaryStatus({txstatus:1,externalref:ref,amount:20},ref,20)).toBe("provider_paid");
   for(const s of [{txstatus:0,externalref:ref,amount:20},{txstatus:2,externalref:ref},{txstatus:2,externalref:ref,amount:19},{txstatus:1,externalref:"other",amount:20},{txstatus:2,externalref:"other",amount:20}])expect(classifyOrdinaryStatus(s,ref,20)).toBe("provider_unresolved");
 });
});
