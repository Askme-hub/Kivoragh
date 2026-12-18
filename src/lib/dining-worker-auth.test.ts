import {describe,expect,it} from "vitest";
import {validDiningWorkerAuth} from "./dining-worker-auth";
describe("restaurant SMS worker authorization",()=>{
 const secret="a".repeat(40);
 it("accepts only the exact bearer secret",()=>{
  expect(validDiningWorkerAuth("Bearer "+secret,secret)).toBe(true);
  expect(validDiningWorkerAuth("Bearer "+"b".repeat(40),secret)).toBe(false);
  expect(validDiningWorkerAuth("Bearer "+secret+" ",secret)).toBe(false);
  expect(validDiningWorkerAuth(secret,secret)).toBe(false);
 });
 it("fails closed on missing or short values",()=>{
  expect(validDiningWorkerAuth(null,secret)).toBe(false);
  expect(validDiningWorkerAuth("Bearer abc","abc")).toBe(false);
  expect(validDiningWorkerAuth("Bearer "+secret,undefined)).toBe(false);
 });
});
