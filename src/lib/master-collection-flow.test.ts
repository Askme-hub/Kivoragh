import {describe,it,expect,vi} from "vitest";
import {runMasterCollection} from "./master-collection-flow";
const ref="KVG-PAY-"+"a".repeat(32);
const body={type:1,channel:"MTN",currency:"GHS",payer:"0240000000",amount:"10.00",externalref:ref,accountnumber:"test-account"};
describe("Moolre master collection",()=>{
 it("asks for OTP without creating another request",async()=>{
  const send=vi.fn().mockResolvedValue({code:"TP14"}),allowed=vi.fn().mockResolvedValue(true);
  expect(await runMasterCollection(body,ref,undefined,send,allowed)).toBe("otp_required");
  expect(send).toHaveBeenCalledTimes(1);expect(allowed).not.toHaveBeenCalled();
 });
 it("continues verified OTP once with original reference and no OTP",async()=>{
  const send=vi.fn().mockResolvedValueOnce({code:"TP17"}).mockResolvedValueOnce({code:"TR099"});
  expect(await runMasterCollection(body,ref,"123456",send,async()=>true)).toBe("prompt");
  expect(send.mock.calls).toEqual([[{...body,otpcode:"123456"}],[body,ref]]);
 });
 it("does not continue if cancellation or release check fails",async()=>{
  const send=vi.fn().mockResolvedValue({code:"TP17"});
  expect(await runMasterCollection(body,ref,"123456",send,async()=>false)).toBe("review");
  expect(send).toHaveBeenCalledTimes(1);
 });
 it("does not continue an unexpected initial TP17",async()=>{
  const send=vi.fn().mockResolvedValue({code:"TP17"});
  expect(await runMasterCollection(body,ref,undefined,send,async()=>true)).toBe("review");
  expect(send).toHaveBeenCalledTimes(1);
 });
 it("does not loop on repeated TP17",async()=>{
  const send=vi.fn().mockResolvedValue({code:"TP17"});
  expect(await runMasterCollection(body,ref,"123456",send,async()=>true)).toBe("review");
  expect(send).toHaveBeenCalledTimes(2);
 });
 it("retains uncertain submission without retry",async()=>{
  const send=vi.fn().mockResolvedValueOnce({code:"TP17"}).mockRejectedValueOnce(new Error("timeout"));
  await expect(runMasterCollection(body,ref,"123456",send,async()=>true)).rejects.toThrow("timeout");
  expect(send).toHaveBeenCalledTimes(2);
 });
 it("waits for status on TP18, and never retries a rejection",async()=>{
  for(const [code,outcome] of [["TP18","prompt"],["OTP429","review"],["AIN01","review"]]){
   const send=vi.fn().mockResolvedValue({code});
   expect(await runMasterCollection(body,ref,undefined,send,async()=>true)).toBe(outcome);
   expect(send).toHaveBeenCalledTimes(1);
  }
 });
 it("does not continue when the authorization check throws",async()=>{
  const send=vi.fn().mockResolvedValue({code:"TP17"});
  await expect(runMasterCollection(body,ref,"123456",send,async()=>{throw Error("unavailable")})).rejects.toThrow("unavailable");
  expect(send).toHaveBeenCalledTimes(1);
 });
});
