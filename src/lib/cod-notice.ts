export type CodNotice = { kind:"minimum"|"amount"|"active"|"restricted"|"issue"|"support"; limit?:number };
/** Map only known eligibility denials. Never treat an ambiguous payment error as safe to retry. */
export function classifyCodDenial(message:string):CodNotice|null {
 const m=message.trim();
 const minimum=/^COD_LIMIT_MINIMUM:\s*(\d+(?:\.\d{1,2})?)[.!]?$/i.exec(m);
 if(minimum&&Number.isFinite(Number(minimum[1])))return {kind:"minimum",limit:Number(minimum[1])};
 const amount=/^(?:Combined checkout exceeds your COD limit of GHS|COD_LIMIT_AMOUNT:)\s*(\d+(?:\.\d{1,2})?)[.!]?$/i.exec(m);
 if(amount&&Number.isFinite(Number(amount[1])))return {kind:"amount",limit:Number(amount[1])};
 if(/^(?:You have reached your active COD purchase limit|You have 3 pending Pay on Delivery orders\. Please receive them before ordering more\.|COD_LIMIT_ACTIVE)[.!]?$/i.test(m))return {kind:"active"};
 if(/^(?:COD unavailable\. Please pay online|COD_LIMIT_RESTRICTED)[.!]?$/i.test(m))return {kind:"restricted"};
 if(/^(?:Resolve your outstanding order issue before using COD|COD_LIMIT_ISSUE)[.!]?$/i.test(m))return {kind:"issue"};
 if(/^(?:Phone verification requires support review|COD_LIMIT_SUPPORT)[.!]?$/i.test(m))return {kind:"support"};
 return null;
}
