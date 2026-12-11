export const GHANA_REGIONS = ["Greater Accra","Ashanti","Western","Western North","Central","Eastern","Volta","Oti","Bono","Bono East","Ahafo","Northern","North East","Savannah","Upper East","Upper West"] as const;
export type RegionalDelivery = {seller_id:string;region:string;delivery_enabled:boolean;delivery_fee:number;delivery_days:number;cod_enabled:boolean};
export function validRegionalRate(r:RegionalDelivery){
  return GHANA_REGIONS.some(region=>region===r.region)&&Number.isFinite(r.delivery_fee)&&r.delivery_fee>=0&&r.delivery_fee<=10000&&Math.abs(Math.round(r.delivery_fee*100)-r.delivery_fee*100)<1e-7&&Number.isInteger(r.delivery_days)&&r.delivery_days>=1&&r.delivery_days<=60&&(!r.cod_enabled||r.delivery_enabled);
}
export function estimatedDeliveryDate(days:number, now:Date=new Date()){
  if(!Number.isInteger(days)||days<1||days>60||!Number.isFinite(now.getTime()))throw Error("Invalid delivery estimate");
  // Ghana observes UTC throughout the year. Date arithmetic is independent of device timezone.
  const date=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+days));
  return date.toISOString().slice(0,10);
}
export function formatDeliveryDate(days:number,now:Date=new Date()){
  return new Intl.DateTimeFormat("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"Africa/Accra"}).format(new Date(estimatedDeliveryDate(days,now)+"T00:00:00Z"));
}
export function regionalRate(rows:RegionalDelivery[],sellerId:string,region:string){
  return rows.find(r=>r.seller_id===sellerId&&r.region===region);
}

/** Existing shops retain legacy pricing until they save their regional configuration. */
export function resolveRegionalDelivery(rows:RegionalDelivery[],sellerId:string,region:string){
  const own=rows.filter(r=>r.seller_id===sellerId);
  if(!own.length)return {mode:"legacy" as const};
  const rate=regionalRate(own,sellerId,region);
  if(!rate||!validRegionalRate(rate)||!rate.delivery_enabled)return {mode:"unavailable" as const};
  return {mode:"configured" as const,rate};
}
