import { describe, expect, it, beforeEach } from "vitest";
import { formatGHC, useShop, type Product } from "./store";
const product: Product = { id: "test", name: "Test item", price: 10.25, image: "", stock: 3, sellerId: "seller" };
describe("Ghana cedi formatting", () => {
  it("preserves fractional cedis", () => {
    expect(formatGHC(10.25)).toBe("GH₵ 10.25");
    expect(formatGHC(0)).toBe("GH₵ 0.00");
    expect(formatGHC(0.01)).toBe("GH₵ 0.01");
  });
});
describe("cart stock limits", () => {
  beforeEach(() => useShop.setState({cart: [],wishlist: []}));
  it("does not add above stock", () => {
    expect(useShop.getState().addToCart(product, 2)).toBe(true);
    expect(useShop.getState().addToCart(product, 2)).toBe(false);
    expect(useShop.getState().cartCount()).toBe(3);
    expect(useShop.getState().cartTotal()).toBe(30.75);
  });
  it("clamps stock changes", () => {
    useShop.getState().addToCart(product, 3);
    useShop.getState().syncStock({test: 1});
    expect(useShop.getState().cartCount()).toBe(1);
    useShop.getState().syncStock({test: 0});
    expect(useShop.getState().cartCount()).toBe(0);
  });
});
