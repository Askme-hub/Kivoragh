import {matchingPurchasedIds,type PurchasedLine} from "./instant-cart-reconcile";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Product = {
  productType?: "marketplace" | "food";
  id: string;
  name: string;
  price: number;
  regularPrice?: number;
  priceStatus?: "regular" | "promotion";
  promotionEndsAt?: string;
  oldPrice?: number;
  image: string;
  stock?: number;
  discount?: number;
  sellerId?: string;
  category?: string;
  description?: string;
};

export type CartMode = "marketplace" | "food";
export type CartLine = { product: Product; qty: number };
export const cartModeOf = (product: Product): CartMode => product.productType === "food" ? "food" : "marketplace";
export const cartForMode = (cart: CartLine[], mode: CartMode) => cart.filter(line => cartModeOf(line.product) === mode);

type Store = {
  cart: { product: Product; qty: number }[];
  wishlist: Product[];
  addToCart: (p: Product, qty?: number) => boolean;
  removeFromCart: (id: string) => void;
  updateQty: (id: string, qty: number) => boolean;
  syncStock: (stocks: Record<string, number>) => void;
  clearCart: () => void;
  removePurchasedLines: (lines: CartLine[]) => void;
  reconciledInstantGroups: Record<string,true>;
  reconcileInstantCart: (accountId:string,groupId:string,lines:PurchasedLine[])=>number;
  toggleWishlist: (p: Product) => void;
  isWishlisted: (id: string) => boolean;
  cartCount: () => number;
  cartTotal: () => number;
};

export const useShop = create<Store>()(
  persist(
    (set, get) => ({
      cart: [],
      wishlist: [],
      reconciledInstantGroups: {},
      reconcileInstantCart: (accountId,groupId,lines)=>{
        const key=accountId+':'+groupId;
        const s=get();
        if(s.reconciledInstantGroups?.[key])return 0;
        const ids=new Set(matchingPurchasedIds(s.cart,lines));
        set({cart:s.cart.filter(c=>!ids.has(c.product.id)),reconciledInstantGroups:{...s.reconciledInstantGroups,[key]:true}});
        return ids.size;
      },
      addToCart: (p, qty = 1) => {
        if (!p.id || !Number.isSafeInteger(qty) || qty <= 0 || !Number.isFinite(p.price) || p.price < 0) return false;
        const s = get();
        const existing = s.cart.find(c => c.product.id === p.id);
        const max = p.stock;
        const desired = (existing?.qty ?? 0) + qty;
        if (max == null || !Number.isSafeInteger(max) || max <= 0 || !Number.isSafeInteger(desired) || desired > max) return false;
        set({cart: existing ? s.cart.map(c => c.product.id === p.id ? {product:p,qty:desired} : c) : [...s.cart,{product:p,qty:desired}]});
        return true;
      },
      removeFromCart: (id) =>
        set((s) => ({ cart: s.cart.filter((c) => c.product.id !== id) })),
      updateQty: (id, qty) => {
        if (!Number.isSafeInteger(qty) || qty < 0) return false;
        const s = get();
        const item = s.cart.find(c => c.product.id === id);
        if (!item) return false;
        if (qty === 0) {
          set({cart:s.cart.filter(c => c.product.id !== id)});
          return true;
        }
        // Decreases are allowed even when stock is below the requested quantity.
        if (qty > item.qty && (item.product.stock == null || !Number.isSafeInteger(item.product.stock) || qty > item.product.stock)) return false;
        if (qty !== item.qty) set({cart:s.cart.map(c => c.product.id === id ? {...c,qty} : c)});
        return true;
      },
      syncStock: (stocks) =>
        set((s) => {
          let changed=false;
          const cart=s.cart.map(c => {
            const stock=stocks[c.product.id];
            if (!Number.isSafeInteger(stock) || stock<0 || stock===c.product.stock) return c;
            changed=true;
            return {...c,product:{...c.product,stock}};
          });
          return changed ? {cart} : s;
        }),
      clearCart: () => set({ cart: [] }),
      removePurchasedLines: (lines) => set(s => ({cart:s.cart.filter(c => !lines.some(p => p.product.id===c.product.id && p.qty===c.qty && p.product.price===c.product.price && p.product.sellerId===c.product.sellerId && cartModeOf(p.product)===cartModeOf(c.product)))})),
      toggleWishlist: (p) =>
        set((s) => ({
          wishlist: s.wishlist.find((w) => w.id === p.id)
            ? s.wishlist.filter((w) => w.id !== p.id)
            : [...s.wishlist, p],
        })),
      isWishlisted: (id) => !!get().wishlist.find((w) => w.id === id),
      cartCount: () => get().cart.reduce((a, c) => a + c.qty, 0),
      cartTotal: () =>
        get().cart.reduce((a, c) => a + c.product.price * c.qty, 0),
    }),
    { name: "jumia-shop" }
  )
);

export const formatGHC = (n: number) =>
  `GH₵ ${Number(n).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
