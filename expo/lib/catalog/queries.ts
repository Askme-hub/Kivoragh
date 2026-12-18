// Builds the catalogue's read queries. Mirrors the website's src/lib/products.ts, catalogue-search.ts and stores.ts,
// so the phone shows exactly what the website would: approved, priced, in stock, and food kept apart from the shop.

export const PRICED_FIELDS =
  "id,name,description,price,old_price,image_url,stock,discount,category,seller_id,regular_price,price_status,promotion_ends_at,product_type";

export const PAGE_SIZE = 24;

export type CatalogueSort = "newest" | "price-low" | "price-high" | "name";

export const SORT_LABELS: Record<CatalogueSort, string> = {
  newest: "Newest",
  "price-low": "Price: low to high",
  "price-high": "Price: high to low",
  name: "Name A–Z",
};

export function cleanSearch(value: string): string {
  return value.trim().replace(/\s+/g, " ").slice(0, 120);
}

/** Only letters and numbers may enter a filter expression. */
export function searchTerms(value: string): string[] {
  return [...new Set(cleanSearch(value).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].slice(0, 12);
}

type Pair = [string, string];

function encode(pairs: Pair[]): string {
  return pairs.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");
}

/** What every public product read insists on. */
function available(): Pair[] {
  return [
    ["price", "not.is.null"],
    ["approval_status", "eq.approved"],
    ["stock", "gt.0"],
  ];
}

// Every order ends on the unique id, so pages never repeat or skip a product.
function orderFor(sort: CatalogueSort): string {
  if (sort === "price-low") return "price.asc,id.asc";
  if (sort === "price-high") return "price.desc,id.asc";
  if (sort === "name") return "name.asc,id.asc";
  return "created_at.desc,id.asc";
}

/** Lightweight taxonomy data for a seller's available products, independent of listing pages. */
export function storeFacetQuery(sellerId:string,productType:"marketplace"|"food",offset:number,limit=500):string{
  return encode([["select","category,subcategory_id"],...available(),["seller_id",`eq.${sellerId}`],["product_type",`eq.${productType}`],["order","id.asc"],["limit",String(limit)],["offset",String(offset)]]);
}
export interface ListingFilter {
  category?: string;
  subcategoryId?: string;
  sellerId?: string;
  search?: string;
  /** For each search word, the subcategories it names (see sections.ts); their products match that word too. */
  sectionIds?: string[][];
  productType?: "marketplace" | "food";
  sort?: CatalogueSort;
}

/** One page of a product listing. */
export function listingQuery(filter: ListingFilter, offset: number, limit = PAGE_SIZE): string {
  const pairs: Pair[] = [["select", PRICED_FIELDS], ...available(), ["product_type", `eq.${filter.productType ?? "marketplace"}`]];
  if (filter.category) pairs.push(["category", `eq.${filter.category}`]);
  if (filter.subcategoryId) pairs.push(["subcategory_id", `eq.${filter.subcategoryId}`]);
  if (filter.sellerId) pairs.push(["seller_id", `eq.${filter.sellerId}`]);
  searchTerms(filter.search ?? "").forEach((term, i) => {
    const ids = filter.sectionIds?.[i] ?? [];
    const section = ids.length ? `,subcategory_id.in.(${ids.join(",")})` : "";
    pairs.push(["or", `(name.ilike.*${term}*,category.ilike.*${term}*,description.ilike.*${term}*${section})`]);
  });
  pairs.push(["order", orderFor(filter.sort ?? "newest")], ["limit", String(limit)], ["offset", String(offset)]);
  return encode(pairs);
}

/** Named products that can be bought now, from the shop side only (flash sale items). */
export function byIdsQuery(ids: string[]): string {
  return encode([["select", PRICED_FIELDS], ...available(), ["product_type", "eq.marketplace"], ["id", `in.(${ids.join(",")})`]]);
}

/** One approved product with every photo; stock is left open so a sold-out product still explains itself. */
export function detailQuery(id: string): string {
  return encode([["select", `${PRICED_FIELDS},image_urls`], ["id", `eq.${id}`], ["approval_status", "eq.approved"], ["limit", "1"]]);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isProductId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
