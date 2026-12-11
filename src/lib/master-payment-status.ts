// A definitive failure must be matched to the original provider transaction.
// Missing currency is permitted only for diagnostic failure reporting: Moolre's
// documented payment-status response does not always include currency.
// This does not authorize cancellation, a new payment, or stock release.
export function masterStatusCode(value:unknown):0|1|2|null {
 if(value===0||value==="0")return 0;
 if(value===1||value==="1")return 1;
 if(value===2||value==="2")return 2;
 return null;
}
export function isMatchedMasterFailure(
 payment:{txstatus:unknown;reference:unknown;accountMatches:boolean;amount:unknown;currency:unknown},
 reference:string,expectedAmount:unknown
):boolean{
 const asAmount=(v:unknown)=>typeof v==="number"?v:typeof v==="string"&&/^\d+(\.\d{1,2})?$/.test(v)?Number(v):NaN;
 const amount=asAmount(payment.amount),expected=asAmount(expectedAmount);
 return masterStatusCode(payment.txstatus)===2&&payment.reference===reference&&payment.accountMatches===true&&
  (payment.currency==null||payment.currency==="GHS")&&Number.isFinite(amount)&&Number.isFinite(expected)&&amount>0&&expected>0&&
  Math.abs(amount*100-Math.round(amount*100))<0.00001&&Math.abs(expected*100-Math.round(expected*100))<0.00001&&
  Math.round(amount*100)===Math.round(expected*100);
}
