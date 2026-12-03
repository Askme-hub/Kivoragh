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
    expect(useShop.getState().cartCount()).toBe(2);
    expect(useShop.getState().cartTotal()).toBe(20.5);
  });
  it("preserves requested quantities when stock changes", () => {
    useShop.getState().addToCart(product, 3);
    useShop.getState().syncStock({test: 1});
    expect(useShop.getState().cartCount()).toBe(3);
    expect(useShop.getState().cart[0].product.stock).toBe(1);
    useShop.getState().syncStock({test: 0});
    expect(useShop.getState().cartCount()).toBe(3);
    expect(useShop.getState().cart[0].product.stock).toBe(0);
    expect(useShop.getState().updateQty("test",2)).toBe(true);
    expect(useShop.getState().updateQty("test",3)).toBe(false);
    expect(useShop.getState().updateQty("test",0)).toBe(true);
    expect(useShop.getState().cartCount()).toBe(0);
  });
  it("rejects invalid quantities and unknown stock without modifying the cart",()=>{
    for(const qty of [0,-1,0.5,NaN,Infinity])expect(useShop.getState().addToCart(product,qty)).toBe(false);
    expect(useShop.getState().addToCart({...product,stock:undefined})).toBe(false);
    expect(useShop.getState().addToCart({...product,price:NaN})).toBe(false);
    expect(useShop.getState().cartCount()).toBe(0);
  });
  it("does not change cart object identity on unchanged stock",()=>{
    useShop.getState().addToCart(product);
    const cart=useShop.getState().cart;
    useShop.getState().syncStock({test:3});
    expect(useShop.getState().cart).toBe(cart);
  });
});
