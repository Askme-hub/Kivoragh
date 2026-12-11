// One DB-claimed attempt may include the documented post-verification
// continuation. Never repeat a provider call after timeout or unknown outcome.
type Reply={code?:string};
type Outcome="otp_required"|"prompt"|"review";
export async function runMasterCollection(
 body:Record<string,unknown>,reference:string,otp:string|undefined,
 send:(body:Record<string,unknown>,idempotencyKey?:string)=>Promise<Reply>,
 continuationAllowed:()=>Promise<boolean>
):Promise<Outcome>{
 const request=otp===undefined?{...body}:{...body,otpcode:otp};
 let result=await send(request);
 if(result.code==="TP17"){
  // A successful OTP response is not a payment. Only the already claimed
  // OTP operation may continue, with identical financial details and no OTP.
  if(otp===undefined||!await continuationAllowed())return "review";
  const next={...body};
  delete next.otpcode;
  result=await send(next,reference);
  // No recursive continuation or second OTP after this provider submission.
  return result.code==="TR099"||result.code==="TP18"?"prompt":"review";
 }
 if(result.code==="TP14")return "otp_required";
 return result.code==="TR099"||result.code==="TP18"?"prompt":"review";
}
