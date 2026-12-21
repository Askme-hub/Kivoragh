import {describe,it,expect} from "vitest";
import {verifiedDiningEvidence} from "./dining-payment-verification";
import {diningNext} from "./dining-collection-flow";
const reference="KVP-"+"a".repeat(32);
const evidence={reference,txstatus:1,accountMatches:true,amount:"102.10",currency:"GHS",transactionId:"test-123"};
describe("prepaid dine-in",()=>{
 it("requires the exact amount including the fee",()=>{
  expect(verifiedDiningEvidence(evidence,reference,102.10)?.amountGhs).toBe(102.10);
  expect(verifiedDiningEvidence(evidence,reference,100)).toBeNull();
 });
 it("keeps pending, mismatched and unverified events out of preparation",()=>{
  for(const change of [{txstatus:0},{currency:"USD"},{accountMatches:false},{transactionId:""},{reference:reference.replace("KVP","KVD")}]){
   expect(verifiedDiningEvidence({...evidence,...change},reference,102.10)).toBeNull();
  }
 });
 it("treats a collection prompt as a prompt only",()=>{
  expect(diningNext("initial_claimed","TR099")).toBe("prompt");
  expect(diningNext("initial_claimed",undefined)).toBe("review");
 });
});
