/** The database is the pricing authority; never coerce a NULL price into zero. */
export type PriceFields={price:number|null;regular_price:number|null;price_status:string|null;promotion_ends_at:string|null};
/** View rows are typed nullable; a row that passes this check has its core product fields present. */
type CoreFields={id:string;name:string;stock:number};
export function validStorefrontPrice<T extends PriceFields>(row:T):row is T&{price:number;regular_price:number;price_status:string}&(T extends {id:unknown}?{id:string}:unknown)&(T extends {name:unknown}?{name:string}:unknown)&(T extends {stock:unknown}?{stock:number}:unknown){
  const r=row as T&Partial<Record<keyof CoreFields,unknown>>;
  if("id" in r&&typeof r.id!=="string")return false;
  if("name" in r&&typeof r.name!=="string")return false;
  if("stock" in r&&typeof r.stock!=="number")return false;
  return (row.price_status==="regular"||row.price_status==="promotion")
    &&typeof row.price==="number"&&Number.isFinite(row.price)&&row.price>=0
    &&typeof row.regular_price==="number"&&Number.isFinite(row.regular_price)&&row.regular_price>=row.price
    &&(row.price_status==="regular"?row.price===row.regular_price:
       row.price<row.regular_price&&!!row.promotion_ends_at&&Number.isFinite(Date.parse(row.promotion_ends_at)));
}
export const PRICE_REFRESH_MS=60_000;
