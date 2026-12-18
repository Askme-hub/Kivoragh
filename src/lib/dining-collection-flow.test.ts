import {describe,it,expect} from "vitest";
import {diningNext} from "./dining-collection-flow";
describe("dining collection step",()=>{
 it("accepts only one explicit OTP continuation",()=>{
  expect(diningNext("initial_claimed","TP14")).toBe("otp_ready");
  expect(diningNext("otp_claimed","TP17")).toBe("continuation_claimed");
  expect(diningNext("initial_claimed","TP17")).toBe("review");
  expect(diningNext("continuation_claimed","TP17")).toBe("review");
  expect(diningNext("otp_claimed","TP14")).toBe("review");
 });
 it("never concludes paid or retries after ambiguous replies",()=>{
  for(const c of ["TP18","OTP429","TP15","SYS500",undefined])expect(diningNext("initial_claimed",c)).toBe("review");
  expect(diningNext("continuation_claimed","TR099")).toBe("prompt");
 });
});
