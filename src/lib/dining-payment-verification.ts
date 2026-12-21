import {masterStatusCode} from "./master-payment-status";
export type DiningProviderStatus={txstatus:unknown;reference:unknown;accountMatches:boolean;amount:unknown;currency:unknown;transactionId:unknown};
const amount=(value:unknown)=>typeof value==="number"?value:typeof value==="string"&&/^\d+(\.\d{1,2})?$/.test(value)?Number(value):NaN;
export function verifiedDiningEvidence(s:DiningProviderStatus,reference:string,expectedAmount:unknown){
 const a=amount(s.amount),e=amount(expectedAmount),status=masterStatusCode(s.txstatus);
 if(!/^KV[DP]-[a-f0-9]{32}$/.test(reference)||s.reference!==reference||s.accountMatches!==true||s.currency!=="GHS"||
  !(status===1||status===2)||!Number.isFinite(a)||!Number.isFinite(e)||a<=0||e<=0||
  Math.abs(a*100-Math.round(a*100))>0.00001||Math.abs(e*100-Math.round(e*100))>0.00001||Math.round(a*100)!==Math.round(e*100)||
  typeof s.transactionId!=="string"||s.transactionId.trim().length<3||s.transactionId.length>200||/[\u0000-\u001f\u007f]/.test(s.transactionId))return null;
 return {reference,amountGhs:Math.round(a*100)/100,status,transactionId:s.transactionId};
}
