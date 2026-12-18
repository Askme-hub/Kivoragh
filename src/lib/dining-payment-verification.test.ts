import {describe,it,expect} from "vitest";
import {verifiedDiningEvidence} from "./dining-payment-verification";
const ref="KVD-"+"a".repeat(32);
const valid={txstatus:1,reference:ref,accountMatches:true,amount:"101.25",currency:"GHS",transactionId:"provider-test-id"};
describe("restaurant provider evidence",()=>{
 it("matches exact success or failure",()=>{expect(verifiedDiningEvidence(valid,ref,101.25)?.status).toBe(1);expect(verifiedDiningEvidence({...valid,txstatus:2},ref,101.25)?.status).toBe(2);});
 it("does not accept unresolved, missing or wrongly matched evidence",()=>{
  for(const patch of [{txstatus:0},{txstatus:3},{reference:"other"},{accountMatches:false},{currency:null},{currency:"USD"},{amount:101.251},{amount:"101.24"},{amount:null},{transactionId:null}])
   expect(verifiedDiningEvidence({...valid,...patch},ref,101.25)).toBeNull();
 });
 it("rejects another channel's reference",()=>expect(verifiedDiningEvidence({...valid,reference:"KV-123"},"KV-123",101.25)).toBeNull());
});
