import {describe,it,expect,vi} from "vitest";

const {rpc,from,sendSMS}=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),sendSMS:vi.fn()}));
vi.mock("@/integrations/supabase/client.server",()=>({supabaseAdmin:{rpc,from,auth:{admin:{}}}}));
vi.mock("@/lib/sms.server",()=>({sendSMS}));

import {handleMobileAuth,options} from "./mobile-auth.server";

const call=(body:object)=>handleMobileAuth(new Request("https://kivoragh.shop/api/public/mobile-auth",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}));
const phone="233257000000",challenge="11111111-1111-4111-8111-111111111111";

describe("phone app sign-in service",()=>{
 it("keeps registration and SMS reset switched off",async()=>{
  const unused=[
   {action:"signup_send",phone},
   {action:"signup_finish",phone,challenge,code:"123456",name:"Test Buyer",password:"password1",agree:true},
   {action:"recovery_send",phone},
   {action:"recovery_finish",phone,challenge,code:"123456",password:"password1"}
  ];
  for(const body of unused){
   const response=await call(body);
   expect(response.status).toBe(404);
  }
  expect(sendSMS).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
 });
 it("requires authentication before using any SMS or database quota",async()=>{
  rpc.mockClear();from.mockClear();sendSMS.mockClear();
  for(const body of [{action:"send",phone},{action:"verify",phone,challenge,code:"123456"}]){
   const response=await call(body);
   expect(response.status).toBe(401);
  }
  expect(sendSMS).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
 });
 it("still accepts the sign-in action",async()=>{
  rpc.mockResolvedValue({data:false,error:null});
  const response=await call({action:"login",phone,password:"wrong"});
  expect(response.status).toBe(429);
  expect(rpc).toHaveBeenCalled();
 });
 it("lets only the app, the website and this project's Quick view call it from a browser",async()=>{
  const preflight=(origin:string)=>options(new Request("https://kivoragh.shop/api/public/mobile-auth",{method:"OPTIONS",headers:{origin}}));
  const quickView="https://7ead7f49-a03e-492d-8f25-988581215054-devserver-abc123.lovableproject.com";
  for(const origin of ["https://localhost","https://kivoragh.shop",quickView]){
   const response=await preflight(origin);
   expect(response.status).toBe(204);
   expect(response.headers.get("access-control-allow-origin")).toBe(origin);
  }
  for(const origin of ["https://evil.example","https://00000000-0000-4000-8000-000000000000-devserver-abc123.lovableproject.com",quickView+".evil.example","http://7ead7f49-a03e-492d-8f25-988581215054-devserver-abc123.lovableproject.com","https://7ead7f49-a03e-492d-8f25-988581215054-x.lovableproject.com/@evil.example"]){
   const response=await preflight(origin);
   expect(response.status).toBe(403);
   expect(response.headers.get("access-control-allow-origin")).toBeNull();
  }
  rpc.mockClear();
  const refused=await handleMobileAuth(new Request("https://kivoragh.shop/api/public/mobile-auth",{method:"POST",headers:{"content-type":"application/json",origin:"https://evil.example"},body:JSON.stringify({action:"login",phone,password:"wrong"})}));
  expect(refused.status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
 });
});

