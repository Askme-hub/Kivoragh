export type DiningStep="initial_claimed"|"otp_claimed"|"continuation_claimed";
export type DiningNext="otp_ready"|"continuation_claimed"|"prompt"|"review";
export function diningNext(step:DiningStep,code:unknown):DiningNext{
 if(step==="initial_claimed"&&code==="TP14")return "otp_ready";
 if(step==="otp_claimed"&&code==="TP17")return "continuation_claimed";
 if(code==="TR099")return "prompt";
 // TP18/timeouts or unexpected responses are unresolved, not failed. No retry.
 return "review";
}
