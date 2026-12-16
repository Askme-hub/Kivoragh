import {describe,test,expect} from "bun:test";
import {appearanceMode,otpChallenge,validOtp,otpState,verificationMessage} from "./model";

describe("device settings",()=>{
  test("only known appearance modes are restored",()=>{
    expect(appearanceMode("dark")).toBe("dark");
    expect(appearanceMode("light")).toBe("light");
    expect(appearanceMode("system")).toBe("system");
    expect(appearanceMode("invalid")).toBe("system");
    expect(appearanceMode(null)).toBe("system");
  });
  test("requires a six-digit code and UUID challenge",()=>{
    expect(validOtp("000001")).toBe(true);
    expect(validOtp("12345")).toBe(false);
    expect(validOtp("abcdef")).toBe(false);
    expect(otpChallenge("11111111-1111-4111-8111-111111111111")).toBe(true);
    expect(otpChallenge("invalid")).toBe(false);
  });
  test("requires a match and valid recent verification time",()=>{
    const phone="233257000000", now=Date.parse("2026-12-16T12:00:00Z");
    expect(otpState(phone,phone,new Date(now-1000).toISOString(),now)).toBe("fresh");
    expect(otpState(phone,phone,new Date(now-86400000).toISOString(),now)).toBe("renew");
    expect(otpState(phone,"233257000001",new Date(now-1000).toISOString(),now)).toBe("unverified");
    expect(otpState(phone,phone,new Date(now+1000).toISOString(),now)).toBe("unverified");
    expect(otpState(phone,phone,null,now)).toBe("unverified");
    expect(otpState(phone,phone,"invalid",now)).toBe("unverified");
  });
  test("failed verification is not reported as success",()=>{
    expect(verificationMessage(401,"send")).toContain("sign in");
    expect(verificationMessage(429,"send")).toContain("Too many");
    expect(verificationMessage(404,"verify")).toContain("not active");
    expect(verificationMessage(400,"verify")).toContain("Invalid");
  });
});
