// The database is the pricing authority. These checks mirror the website's src/lib/pricing.ts and src/lib/products.ts:
// a row whose price cannot be confirmed is refused, never shown with a guessed or zero price.

export interface PricedRow {
  id: string | null;
  name: string | null;
  description: string | null;
  price: number | null;
  old_price: number | null;
  image_url: string | null;
  image_urls?: string[] | null;
  stock: number | null;
  category: string | null;
  seller_id: string | null;
  regular_price: number | null;
  price_status: string | null;
  promotion_ends_at: string | null;
  product_type: string | null;
}

export interface Product {
  id: string;
  name: string;
  description?: string;
  price: number;
  /** A higher earlier price, present only when the database holds one above the current price. */
  oldPrice?: number;
  regularPrice: number;
  priceStatus: "regular" | "promotion";
  promotionEndsAt?: string;
  image: string;
  images: string[];
  stock: number;
  category?: string;
  sellerId?: string;
  productType: "food" | "marketplace";
}

export function validStorefrontPrice(row: Pick<PricedRow, "price" | "regular_price" | "price_status" | "promotion_ends_at">): boolean {
  const { price, regular_price: regular, price_status: status, promotion_ends_at: ends } = row;
  if (status !== "regular" && status !== "promotion") return false;
  if (typeof price !== "number" || !Number.isFinite(price) || price < 0) return false;
  if (typeof regular !== "number" || !Number.isFinite(regular) || regular < price) return false;
  if (status === "regular") return price === regular;
  return price < regular && !!ends && Number.isFinite(Date.parse(ends));
}

export function toProduct(row: PricedRow): Product {
  if (typeof row.id !== "string" || typeof row.name !== "string" || typeof row.stock !== "number" || !validStorefrontPrice(row)) {
    throw new Error("Product price unavailable");
  }
  const price = row.price as number;
  const old = row.old_price == null ? undefined : Number(row.old_price);
  const image = row.image_url ?? "";
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    price,
    oldPrice: old !== undefined && Number.isFinite(old) && old > price ? old : undefined,
    regularPrice: row.regular_price as number,
    priceStatus: row.price_status as "regular" | "promotion",
    promotionEndsAt: row.promotion_ends_at ?? undefined,
    image,
    images: [...new Set([image, ...(row.image_urls ?? [])].filter(Boolean))],
    stock: row.stock,
    category: row.category ?? undefined,
    sellerId: row.seller_id ?? undefined,
    productType: row.product_type === "food" ? "food" : "marketplace",
  };
}

/** "GH₵ 1 250" or "GH₵ 12.50": whole cedis without decimals, thousands set apart by a space, as on the website. */
export function formatPrice(value: number): string {
  const [whole, cents] = (Number.isInteger(value) ? String(value) : value.toFixed(2)).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `GH₵ ${cents ? `${grouped}.${cents}` : grouped}`;
}

/** The whole-number saving against the earlier price; 0 when there is none to show. */
export function discountPercent(price: number, oldPrice: number | undefined): number {
  if (oldPrice === undefined || !(oldPrice > price)) return 0;
  return Math.round(((oldPrice - price) * 100) / oldPrice);
}
