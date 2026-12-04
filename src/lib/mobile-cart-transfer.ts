// Cart handoff format: product UUIDs and quantities only. No prices or credentials.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CART_PREFIX="#kivora-cart=";
export function parseCartHash(hash:string):Array<{id:string;qty:number}>|null{
 if(!hash.startsWith(CART_PREFIX)||hash.length>4096)return null;
 try{
  const raw=JSON.parse(decodeURIComponent(hash.slice(CART_PREFIX.length)));
  if(!Array.isArray(raw)||!raw.length||raw.length>40)return null;
  const seen=new Set<string>();
  const items:Array<{id:string;qty:number}>=[];
  for(const row of raw){
   if(!Array.isArray(row)||row.length!==2||typeof row[0]!=="string"||!uuid.test(row[0])||!Number.isSafeInteger(row[1])||row[1]<1||row[1]>99)return null;
   const id=row[0].toLowerCase();if(seen.has(id))return null;seen.add(id);items.push({id,qty:row[1]});
  }
  return items;
 }catch{return null;}
}
