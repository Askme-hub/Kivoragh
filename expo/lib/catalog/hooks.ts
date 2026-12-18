import { focusManager, QueryClient, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { AppState } from "react-native";

import { SITE_URL } from "@/lib/config";

import type { FlashSale } from "./flash";
import { toProduct, type PricedRow, type Product } from "./pricing";
import { byIdsQuery, detailQuery, listingQuery, storeFacetQuery, PAGE_SIZE, searchTerms, type ListingFilter } from "./queries";
import { createRatingBatcher, type RatingRow } from "./ratings";
import { callFunction, readRows } from "./rest";
import type { SearchSection } from "./sections";

/** Prices and stock are read again this often while a screen is open, as on the website. */
const PRICE_REFRESH_MS = 60_000;

export const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } });

// Coming back to the app counts as looking again: stale prices are refreshed.
focusManager.setEventListener((setFocused) => {
  const subscription = AppState.addEventListener("change", (state) => setFocused(state === "active"));
  return () => subscription.remove();
});

/** Pull-to-refresh: reads everything on screen again and holds the spinner until it is back. */
export function useRefresh() {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void queryClient.invalidateQueries().finally(() => setRefreshing(false));
  }, []);
  return { refreshing, onRefresh };
}

// ── Categories ──────────────────────────────────────────────────────────────

export interface Category {
  id: string;
  name: string;
  slug: string;
  image_url: string | null;
}

// The website's built-in photos, used when a category has no photo of its own.
const asset = (id: string, name: string) => `${SITE_URL}/__l5e/assets-v1/${id}/category-${name}.jpg`;
const groceries = asset("ab9371a3-eb7f-4783-804d-13fd68c3e8ed", "groceries");
const DEFAULT_CATEGORY_IMAGES: Record<string, string> = {
  automobile: asset("2a34fa11-1b82-4ded-9d64-696f6c07dce3", "automobile"),
  "baby-products": asset("85477efe-332f-4588-a403-f57e4115d582", "baby-products"),
  books: asset("ea15ec79-e9e7-44b8-a57e-ef029da9f6e3", "books"),
  computing: asset("52eea1c0-6674-4a0d-be2b-4219ce25402c", "computing"),
  electronics: asset("3920b5f5-927c-4b5b-bec0-15058ab5880a", "electronics"),
  fashion: asset("0c40d303-17ea-44ce-b5e2-ffdc0e581ac8", "fashion"),
  gaming: asset("57d67671-ff5b-441d-b90c-6fe041062984", "gaming"),
  groceries,
  "prepared-meals": groceries,
  "bakery-snacks": groceries,
  drinks: groceries,
  "health-beauty": asset("d2ba2e45-2c82-4cd8-942b-7216bd32da42", "health-beauty"),
  "home-office": asset("37ae9073-1faa-4f55-9d99-5952d65f68b2", "home-office"),
  "phones-tablets": asset("4f302f10-6a2c-4d51-bf52-4dc42e099dbd", "phones-tablets"),
  "sporting-goods": asset("3dc7558a-e46f-4661-a465-c9a5cc9bc161", "sporting-goods"),
};

export function useCategories() {
  return useQuery({
    queryKey: ["categories"],
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const { rows } = await readRows<Category>("categories", "select=id,name,slug,image_url&order=sort_order.asc,name.asc", { signal });
      return rows.map((category) => ({ ...category, image_url: category.image_url || DEFAULT_CATEGORY_IMAGES[category.slug] || null }));
    },
  });
}

export interface Subcategory {
  id: string;
  group_name: string;
  name: string;
  image_url: string | null;
}

export function useSubcategories(categoryId: string | undefined) {
  return useQuery({
    queryKey: ["subcategories", categoryId ?? ""],
    enabled: !!categoryId,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const query = `select=id,group_name,name,image_url&category_id=eq.${categoryId}&order=group_name.asc,sort_order.asc,name.asc,id.asc`;
      return (await readRows<Subcategory>("category_subcategories", query, { signal })).rows;
    },
  });
}

/** Every subcategory, read once, so search can match section names. */
export function useAllSubcategories() {
  return useQuery({
    queryKey: ["subcategories", "all"],
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const all: SearchSection[] = [];
      for (;;) {
        const { rows } = await readRows<SearchSection>("category_subcategories", `select=id,category_name,group_name,name,image_url&order=id.asc&limit=1000&offset=${all.length}`, { signal });
        all.push(...rows);
        if (rows.length < 1000) return all;
      }
    },
  });
}

// ── Products ────────────────────────────────────────────────────────────────

export type StoreFacet={category:string|null;subcategory_id:string|null};
export function useStoreFacets(sellerId:string|undefined,productType:"marketplace"|"food"){
  return useQuery({
    queryKey:["products","store-facets",sellerId,productType],
    enabled:!!sellerId,
    refetchInterval:PRICE_REFRESH_MS,
    queryFn:async({signal})=>{
      const unique=new Map<string,StoreFacet>();
      const size=500;
      for(let offset=0;;offset+=size){
        const {rows}=await readRows<StoreFacet>("storefront_product_prices",storeFacetQuery(sellerId!,productType,offset,size),{signal});
        for(const row of rows)unique.set(JSON.stringify([row.category,row.subcategory_id]),row);
        if(rows.length<size)break;
      }
      return [...unique.values()];
    }
  });
}
/** A listing read one page at a time; the next page starts after the rows actually received. */
export function useListing(filter: ListingFilter, enabled = true) {
  return useInfiniteQuery({
    queryKey: ["products", "listing", { ...filter, search: searchTerms(filter.search ?? "") }],
    enabled,
    refetchInterval: PRICE_REFRESH_MS,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      const { rows, total } = await readRows<PricedRow>("storefront_product_prices", listingQuery(filter, pageParam), { signal, count: true });
      return { items: rows.map(toProduct), total, next: pageParam + rows.length };
    },
    getNextPageParam: (last) => (last.items.length === PAGE_SIZE && (last.total === null || last.next < last.total) ? last.next : undefined),
  });
}

/** The pages of a listing as one list without repeats, and the exact number of matches when known. */
export function flattenListing(pages: { items: Product[]; total: number | null }[] | undefined): { items: Product[]; total: number | null } {
  const byId = new Map<string, Product>();
  for (const page of pages ?? []) for (const product of page.items) byId.set(product.id, product);
  return { items: [...byId.values()], total: pages?.[0]?.total ?? null };
}

/** A short, separately cached set for a home section or a rail. */
export function useProductPreview(category: string | undefined, limit: number, enabled = true) {
  return useQuery({
    queryKey: ["products", "preview", category ?? "all", limit],
    enabled,
    refetchInterval: PRICE_REFRESH_MS,
    queryFn: async ({ signal }) => (await readRows<PricedRow>("storefront_product_prices", listingQuery({ category }, 0, limit), { signal })).rows.map(toProduct),
  });
}

function useProductsByIds(ids: string[]) {
  const unique = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ["products", "by-ids", unique],
    enabled: unique.length > 0,
    refetchInterval: PRICE_REFRESH_MS,
    queryFn: async ({ signal }) => {
      const items: Product[] = [];
      for (let i = 0; i < unique.length; i += 100) {
        const { rows } = await readRows<PricedRow>("storefront_product_prices", byIdsQuery(unique.slice(i, i + 100)), { signal });
        items.push(...rows.map(toProduct));
      }
      return items;
    },
  });
}

/** One product. `null` means it is gone or not approved; an unconfirmed price fails the read instead of guessing. */
export function useProductDetail(id: string | undefined) {
  return useQuery({
    queryKey: ["products", "detail", id],
    enabled: !!id,
    staleTime: 0,
    refetchInterval: PRICE_REFRESH_MS,
    queryFn: async ({ signal }) => {
      const { rows } = await readRows<PricedRow>("storefront_product_prices", detailQuery(id as string), { signal });
      return rows[0] ? toProduct(rows[0]) : null;
    },
  });
}

// ── Flash sale ──────────────────────────────────────────────────────────────

/** The sale running right now, if any, and the products it names. */
export function useActiveFlashSale() {
  const sale = useQuery({
    queryKey: ["flash-sale"],
    refetchInterval: PRICE_REFRESH_MS,
    queryFn: async ({ signal }): Promise<FlashSale | null> => {
      const now = new Date().toISOString();
      const query = `select=id,title,ends_at&active=eq.true&starts_at=lte.${encodeURIComponent(now)}&ends_at=gt.${encodeURIComponent(now)}&order=ends_at.asc&limit=1`;
      const current = (await readRows<Omit<FlashSale, "items">>("flash_sales", query, { signal })).rows[0];
      if (!current) return null;
      const items = await readRows<FlashSale["items"][number]>("flash_sale_items", `select=product_id,sale_price&flash_sale_id=eq.${current.id}`, { signal, count: true });
      if (items.total !== items.rows.length) throw new Error("Incomplete flash sale listing");
      return { ...current, items: items.rows };
    },
  });
  const products = useProductsByIds(sale.data?.items.map((item) => item.product_id) ?? []);
  return { sale, products };
}

// ── Ratings and reviews ─────────────────────────────────────────────────────

const loadRating = createRatingBatcher((ids) => callFunction<RatingRow[]>("get_public_product_ratings", { _product_ids: ids }));

/** A product's real rating; nothing is shown until customers have reviewed it. */
export function useProductRating(productId: string | undefined) {
  return useQuery({
    queryKey: ["rating", productId],
    enabled: !!productId,
    staleTime: 5 * 60_000,
    queryFn: () => loadRating(productId as string),
  });
}

export interface Review {
  id: string;
  rating: number;
  body: string | null;
  verified_purchase: boolean;
  seller_reply: string | null;
  created_at: string;
}

const REVIEW_PAGE = 20;

export function useProductReviews(productId: string | undefined) {
  return useInfiniteQuery({
    queryKey: ["reviews", "product", productId],
    enabled: !!productId,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      const query = `select=id,rating,body,verified_purchase,seller_reply,created_at&product_id=eq.${productId}&order=created_at.desc,id.asc&limit=${REVIEW_PAGE}&offset=${pageParam}`;
      const { rows } = await readRows<Review>("reviews", query, { signal });
      return { rows, next: pageParam + rows.length };
    },
    getNextPageParam: (last) => (last.rows.length === REVIEW_PAGE ? last.next : undefined),
  });
}

// ── Sellers ─────────────────────────────────────────────────────────────────

export interface SellerBadge {
  shop_name: string;
  slug: string | null;
  logo_url: string | null;
  verified: boolean;
}

export function useSellerBadge(sellerId: string | undefined) {
  return useQuery({
    queryKey: ["seller-badge", sellerId],
    enabled: !!sellerId,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => (await callFunction<SellerBadge[] | null>("public_seller_badge", { _seller_id: sellerId }, signal))?.[0] ?? null,
  });
}

export interface PublicStore {
  user_id: string;
  slug: string;
  shop_name: string;
  bio: string | null;
  logo_url: string | null;
  banner_url: string | null;
  location: string | null;
  business_category: string | null;
  created_at: string;
  verification_status: string;
}

export function usePublicStore(slug: string | undefined) {
  return useQuery({
    queryKey: ["public-store", slug],
    enabled: !!slug,
    queryFn: async ({ signal }) => (await callFunction<PublicStore[] | null>("public_store", { _slug: slug }, signal))?.[0] ?? null,
  });
}

/** A seller's average from its customers' reviews, as the website works it out; `null` when there are none. */
export function useSellerRating(sellerId: string | undefined) {
  return useQuery({
    queryKey: ["reviews", "seller-rating", sellerId],
    enabled: !!sellerId,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const { rows } = await readRows<{ rating: number }>("reviews", `select=rating&seller_id=eq.${sellerId}`, { signal });
      if (!rows.length) return null;
      const avg = rows.reduce((sum, review) => sum + review.rating, 0) / rows.length;
      return { avg: Math.round(avg * 10) / 10, count: rows.length };
    },
  });
}

export interface FoodSeller {
  user_id: string;
  slug: string;
  shop_name: string;
  logo_url: string | null;
  location: string | null;
  business_category: string | null;
  verification_status: string;
  is_open_now: boolean;
  opens_at: string;
  closes_at: string;
}

export function useFoodSellers() {
  return useQuery({
    queryKey: ["food-sellers"],
    staleTime: 60_000,
    refetchInterval: PRICE_REFRESH_MS,
    queryFn: ({ signal }) => callFunction<FoodSeller[] | null>("public_food_sellers", {}, signal).then((rows) => rows ?? []),
  });
}

