import { describe,it,expect } from "vitest";
import {isMatchedMasterFailure,masterStatusCode,isMissingMasterPayment,canCloseMatchedMasterFailure} from "./master-payment-status";
const ref="KVG-PAY-"+"a".repeat(32);
const failure={txstatus:2,reference:ref,accountMatches:true,amount:"56.00",currency:"GHS"};
describe("Moolre master failure diagnostics",()=>{
 it("recognizes exact matched failure",()=>expect(isMatchedMasterFailure(failure,ref,56)).toBe(true));
 it("allows documented omitted currency only in diagnostic",()=>expect(isMatchedMasterFailure({...failure,currency:undefined},ref,"56.00")).toBe(true));
 it("rejects mismatches and non-terminal statuses",()=>{
  for(const p of [{reference:"other"},{accountMatches:false},{amount:"55"},{amount:undefined},{currency:"USD"},{txstatus:0},{txstatus:1},{txstatus:null}])expect(isMatchedMasterFailure({...failure,...p},ref,56)).toBe(false);
 });
 it("does not coerce missing or malformed status into pending",()=>{for(const x of [null,undefined,"",false,"2x",4])expect(masterStatusCode(x)).toBeNull();expect(masterStatusCode("2")).toBe(2);});
});

it("distinguishes missing provider records without authorizing failure",()=>{expect(masterStatusCode(3)).toBe(3);expect(isMissingMasterPayment({txstatus:3,code:"SS07"})).toBe(true);expect(isMissingMasterPayment({txstatus:null,code:"SS07"})).toBe(true);expect(isMissingMasterPayment({txstatus:1,code:"SS07"})).toBe(false);expect(isMissingMasterPayment({txstatus:null,code:"AIN01"})).toBe(false);expect(isMatchedMasterFailure({...failure,txstatus:3},ref,56)).toBe(false);});

it("requires stronger evidence for stock release",()=>{const p={...failure,transactionId:"provider-123"};expect(canCloseMatchedMasterFailure(p,ref,56)).toBe(true);expect(canCloseMatchedMasterFailure({...p,currency:undefined},ref,56)).toBe(false);expect(canCloseMatchedMasterFailure({...p,transactionId:undefined},ref,56)).toBe(false);expect(canCloseMatchedMasterFailure({...p,txstatus:3},ref,56)).toBe(false);});
