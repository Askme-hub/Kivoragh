import { expect,test } from "bun:test";
import { addressDraft,addressValues,addressWriteQuery,GHANA_REGIONS,locationChanged } from "./address-model";
import { walletBalance,referralCode,inviteLink,referralEvents } from "./rewards-model";
import type { Address } from "./model";
const user="12345678-1234-1234-1234-123456789012";
const address: Address={id:"abcdefab-1234-1234-1234-123456789012",user_id:user,label:"Home",full_name:"Ama K",phone:"0241234567",region:"Western North",city:"Sefwi Wiawso",address:"House 123",notes:null,delivery_type:"door",is_default:true,latitude:6.2,longitude:-2.4,pickup_station:null,updated_at:"2026-12-01T00:00:00Z"};
test("address validates Ghana region and contact, and trims fields",()=>{
  const draft=addressDraft(address);
  expect(GHANA_REGIONS).toHaveLength(16);
  expect(addressValues({...draft,full_name:" Ama K "}).full_name).toBe("Ama K");
  expect(()=>addressValues({...draft,region:"Unknown"})).toThrow();
  expect(()=>addressValues({...draft,phone:"not a phone"})).toThrow();
  expect(()=>addressValues({...draft,address:"x"})).toThrow();
});
test("address changes clear outdated pins but preserve unchanged pins and defaults",()=>{
  const draft=addressDraft(address);
  expect(locationChanged(draft,address)).toBe(false);
  expect(addressValues(draft,address)).not.toHaveProperty("latitude");
  expect(addressValues(draft,address)).not.toHaveProperty("is_default");
  expect(addressValues({...draft,city:"Accra"},address)).toMatchObject({latitude:null,longitude:null});
});
test("address writes refuse wrong owner, pickup records and stale/missing timestamp",()=>{
  expect(addressWriteQuery(user,address)).toContain("user_id=eq."+user);
  expect(addressWriteQuery(user,address)).toContain("delivery_type=eq.door");
  expect(addressWriteQuery(user,address)).toContain("updated_at=eq.");
  expect(()=>addressWriteQuery(user,{...address,user_id:"other"})).toThrow();
  expect(()=>addressWriteQuery(user,{...address,delivery_type:"pickup"})).toThrow();
  expect(()=>addressWriteQuery(user,{...address,updated_at:null})).toThrow();
});
test("wallet is scoped and never hides invalid balance as zero",()=>{
  expect(walletBalance([],user)).toBe(0);
  expect(walletBalance([{user_id:user,currency:"GHS",promotional_balance:12.5}],user)).toBe(12.5);
  expect(()=>walletBalance([{user_id:"other",currency:"GHS",promotional_balance:5}],user)).toThrow();
  expect(()=>walletBalance([{user_id:user,currency:"USD",promotional_balance:5}],user)).toThrow();
  expect(()=>walletBalance([{user_id:user,currency:"GHS",promotional_balance:-1}],user)).toThrow();
});
test("validated referral code uses public website link and rejects malformed code",()=>{
  expect(referralCode([{code:"KIV_42",user_type:"customer"}])).toEqual({code:"KIV_42",userType:"customer"});
  expect(inviteLink("KIV_42")).toBe("https://kivoragh.shop/login?ref=KIV_42");
  expect(()=>inviteLink("x&admin=1")).toThrow();
  expect(()=>referralCode([])).toThrow();
});
test("referral activity refuses other account records",()=>{
  expect(referralEvents([{id:"one",referrer_user_id:user,status:"pending"}],user)).toHaveLength(1);
  expect(()=>referralEvents([{id:"one",referrer_user_id:"other",status:"pending"}],user)).toThrow();
});
