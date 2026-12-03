/** The database is the pricing authority; never coerce a NULL price into zero. */
export type PriceFields={price:number|null;regular_price:number;price_status:string;promotion_ends_at:string|null};
export function validStorefrontPrice(row:PriceFields):row is PriceFields&{price:number}{
  return (row.price_status==="regular"||row.price_status==="promotion")
    &&typeof row.price==="number"&&Number.isFinite(row.price)&&row.price>=0
    &&typeof row.regular_price==="number"&&Number.isFinite(row.regular_price)&&row.regular_price>=row.price
    &&(row.price_status==="regular"?row.price===row.regular_price:
       row.price<row.regular_price&&!!row.promotion_ends_at&&Number.isFinite(Date.parse(row.promotion_ends_at)));
}
export const PRICE_REFRESH_MS=60_000;
