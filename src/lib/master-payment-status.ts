// A definitive failure must be matched to the original provider transaction.
// Missing currency is permitted only for diagnostic failure reporting: Moolre's
// documented payment-status response does not always include currency.
// This does not authorize cancellation, a new payment, or stock release.
export function masterStatusCode(value:unknown):0|1|2|3|null {
 if(value===0||value==="0")return 0;
 if(value===1||value==="1")return 1;
 if(value===2||value==="2")return 2;
 if(value===3||value==="3")return 3;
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

// A missing record is diagnostic only. It must never be treated as a failed debit.
export function isMissingMasterPayment(payment:{txstatus:unknown;code:unknown}){return payment.code==="SS07"&&(masterStatusCode(payment.txstatus)===3||payment.txstatus==null);}

// Stronger evidence than the diagnostic result: only a matched GHS failure
// with an actual provider transaction identifier may close a reserved order.
export function canCloseMatchedMasterFailure(payment:Parameters<typeof isMatchedMasterFailure>[0]&{transactionId:unknown},reference:string,expectedAmount:unknown){return isMatchedMasterFailure(payment,reference,expectedAmount)&&payment.currency==="GHS"&&typeof payment.transactionId==="string"&&payment.transactionId.trim().length>=3&&payment.transactionId.trim().length<=200;}
