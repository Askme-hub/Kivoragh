import {describe,it,expect,vi} from "vitest";

const {rpc,from,sendSMS}=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),sendSMS:vi.fn()}));
vi.mock("@/integrations/supabase/client.server",()=>({supabaseAdmin:{rpc,from,auth:{admin:{}}}}));
vi.mock("@/lib/sms.server",()=>({sendSMS}));

import {handleMobileAuth} from "./mobile-auth.server";

const call=(body:object)=>handleMobileAuth(new Request("https://kivoragh.shop/api/public/mobile-auth",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}));
const phone="233257000000",challenge="11111111-1111-4111-8111-111111111111";

describe("phone app sign-in service",()=>{
 it("keeps registration, SMS reset and number verification switched off",async()=>{
  const unused=[
   {action:"signup_send",phone},
   {action:"signup_finish",phone,challenge,code:"123456",name:"Test Buyer",password:"password1",agree:true},
   {action:"recovery_send",phone},
   {action:"recovery_finish",phone,challenge,code:"123456",password:"password1"},
   {action:"send",phone},
   {action:"verify",phone,challenge,code:"123456"}
  ];
  for(const body of unused){
   const response=await call(body);
   expect(response.status).toBe(404);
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
});
