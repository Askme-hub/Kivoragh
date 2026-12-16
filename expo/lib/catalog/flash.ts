import type { Product } from "./pricing";

export interface FlashSale {
  id: string;
  title: string;
  ends_at: string;
  items: { product_id: string; sale_price: number }[];
}

/**
 * The products a flash sale may show: only those the pricing view itself has on promotion at exactly the sale price.
 * A sale price the view does not confirm is never displayed.
 */
export function flashOffers(sale: FlashSale, products: Product[]): Product[] {
  const prices = new Map(sale.items.map((item) => [item.product_id, Number(item.sale_price)]));
  return products.filter((product) => product.priceStatus === "promotion" && prices.get(product.id) === product.price);
}

/** Whole seconds until the sale ends, never negative. */
export function secondsLeft(endsAt: string, now: number): number {
  const end = Date.parse(endsAt);
  return Number.isFinite(end) ? Math.max(0, Math.floor((end - now) / 1000)) : 0;
}

/** "05h : 07m : 09s" */
export function countdownLabel(seconds: number): string {
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return parts.map((part, index) => `${String(part).padStart(2, "0")}${["h", "m", "s"][index]}`).join(" : ");
}
