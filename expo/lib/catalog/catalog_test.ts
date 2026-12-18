import { describe, expect, test } from "bun:test";

import { countdownLabel, flashOffers, secondsLeft } from "./flash";
import { discountPercent, formatPrice, toProduct, validStorefrontPrice, type PricedRow } from "./pricing";
import { byIdsQuery, detailQuery, isProductId, listingQuery, storeFacetQuery, searchTerms } from "./queries";

const row: PricedRow = {
  id: "92ae23b0-0c0c-4c05-8578-c6b34d870c97",
  name: "Thermos",
  description: null,
  price: 230,
  old_price: 240,
  image_url: "https://example.test/a.jpg",
  image_urls: ["https://example.test/a.jpg", "https://example.test/b.jpg"],
  stock: 3,
  category: "Electronics",
  seller_id: "0e4ab27b-d018-41e3-b384-9875a24a25d2",
  regular_price: 240,
  price_status: "promotion",
  promotion_ends_at: "2026-12-16T18:23:00+00:00",
  product_type: "marketplace",
};

describe("pricing follows the database", () => {
  test("a confirmed promotion keeps its price and earlier price", () => {
    const product = toProduct(row);
    expect(product.price).toBe(230);
    expect(product.oldPrice).toBe(240);
    expect(product.images).toEqual(["https://example.test/a.jpg", "https://example.test/b.jpg"]);
    expect(discountPercent(product.price, product.oldPrice)).toBe(4);
  });
  test("a missing price is refused, never shown as zero", () => {
    expect(validStorefrontPrice({ ...row, price: null })).toBe(false);
    expect(() => toProduct({ ...row, price: null })).toThrow();
  });
  test("a promotion without an end date or a real saving is refused", () => {
    expect(validStorefrontPrice({ ...row, promotion_ends_at: null })).toBe(false);
    expect(validStorefrontPrice({ ...row, price: 240 })).toBe(false);
    expect(validStorefrontPrice({ ...row, price_status: "regular" })).toBe(false);
  });
  test("no discount is invented when the earlier price is not higher", () => {
    expect(toProduct({ ...row, old_price: 200 }).oldPrice).toBeUndefined();
    expect(discountPercent(230, undefined)).toBe(0);
    expect(discountPercent(230, 230)).toBe(0);
  });
  test("prices read as on the website", () => {
    expect(formatPrice(1250)).toBe("GH₵ 1 250");
    expect(formatPrice(12.5)).toBe("GH₵ 12.50");
    expect(formatPrice(0)).toBe("GH₵ 0");
  });
});

describe("catalogue queries", () => {
  const decoded = (query: string) => decodeURIComponent(query);
  test("every listing asks only for approved, priced, in-stock shop products", () => {
    const query = decoded(listingQuery({}, 0));
    for (const rule of ["price=not.is.null", "approval_status=eq.approved", "stock=gt.0", "product_type=eq.marketplace"]) expect(query).toContain(rule);
  });
  test("food is only listed when asked for, and never mixed with the shop", () => {
    const query = decoded(listingQuery({ productType: "food", sellerId: "s1" }, 0));
    expect(query).toContain("product_type=eq.food");
    expect(query).not.toContain("eq.marketplace");
  });
  test("pages move by offset and end their order on the id", () => {
    const query = decoded(listingQuery({ category: "Phones & Tablets", sort: "price-low" }, 24));
    expect(query).toContain("order=price.asc,id.asc");
    expect(query).toContain("offset=24");
    expect(query).toContain("limit=24");
    expect(listingQuery({ category: "Phones & Tablets" }, 0)).toContain("category=eq.Phones%20%26%20Tablets");
  });
  test("search words are stripped to letters and numbers", () => {
    expect(searchTerms("  iPhone),(13*  iphone ")).toEqual(["iphone", "13"]);
    expect(decoded(listingQuery({ search: "a,b)" }, 0))).toContain("or=(name.ilike.*a*,category.ilike.*a*,description.ilike.*a*)");
  });
  test("flash sale and detail reads keep the approval rule", () => {
    expect(decoded(byIdsQuery(["a", "b"]))).toContain("id=in.(a,b)");
    expect(decoded(byIdsQuery(["a"]))).toContain("stock=gt.0");
    expect(decoded(detailQuery(row.id as string))).toContain("approval_status=eq.approved");
    expect(isProductId(row.id)).toBe(true);
    expect(isProductId("1 or 1=1")).toBe(false);
  });
});

describe("flash sales", () => {
  const sale = { id: "s", title: "Deals", ends_at: "2026-12-16T18:23:00+00:00", items: [{ product_id: row.id as string, sale_price: 230 }] };
  test("only products the pricing view confirms at the sale price are offered", () => {
    expect(flashOffers(sale, [toProduct(row)])).toHaveLength(1);
    expect(flashOffers({ ...sale, items: [{ product_id: row.id as string, sale_price: 199 }] }, [toProduct(row)])).toHaveLength(0);
    expect(flashOffers(sale, [toProduct({ ...row, price: 240, price_status: "regular", promotion_ends_at: null })])).toHaveLength(0);
  });
  test("the countdown stops at zero", () => {
    expect(secondsLeft(sale.ends_at, Date.parse(sale.ends_at) - 3_725_000)).toBe(3725);
    expect(secondsLeft(sale.ends_at, Date.parse(sale.ends_at) + 5000)).toBe(0);
    expect(countdownLabel(3725)).toBe("01h : 02m : 05s");
  });
});

test("seller taxonomy and narrowed listing keep seller, product type and availability rules",()=>{
 const facets=new URLSearchParams(storeFacetQuery("seller","marketplace",500));
 expect(facets.get("select")).toBe("category,subcategory_id");
 expect(facets.get("seller_id")).toBe("eq.seller");
 expect(facets.get("product_type")).toBe("eq.marketplace");
 expect(facets.get("approval_status")).toBe("eq.approved");
 expect(facets.get("stock")).toBe("gt.0");
 expect(facets.get("price")).toBe("not.is.null");
 expect(facets.get("offset")).toBe("500");
 const listing=new URLSearchParams(listingQuery({sellerId:"seller",category:"Phones & Tablets",subcategoryId:"linked-id",productType:"marketplace"},0));
 expect(listing.get("category")).toBe("eq.Phones & Tablets");
 expect(listing.get("subcategory_id")).toBe("eq.linked-id");
 expect(listing.get("seller_id")).toBe("eq.seller");
});
