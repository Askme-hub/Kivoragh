import type { Product } from "../catalog/pricing";

export const MAX_LINES = 100;
export const MAX_QTY = 9999;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type CartLine = { product: Product; qty: number };
export type ShoppingState = { cart: CartLine[]; wishlist: Product[] };
export const emptyShopping = (): ShoppingState => ({ cart: [], wishlist: [] });

/** Only compact, public snapshots are stored. They never authorize a purchase. */
export function safeSnapshot(value: unknown): Product | null {
  if (!value || typeof value !== "object") return null;
  const p = value as Partial<Product>;
  if (typeof p.id !== "string" || !UUID.test(p.id) || typeof p.name !== "string" ||
      typeof p.price !== "number" || !Number.isFinite(p.price) || p.price < 0 ||
      typeof p.regularPrice !== "number" || !Number.isFinite(p.regularPrice) || p.regularPrice < p.price ||
      typeof p.stock !== "number" || !Number.isSafeInteger(p.stock) || p.stock < 0 ||
      (p.productType !== "marketplace" && p.productType !== "food") ||
      (p.priceStatus !== "regular" && p.priceStatus !== "promotion")) return null;
  if (p.priceStatus === "regular" && p.price !== p.regularPrice) return null;
  if (p.priceStatus === "promotion" && (p.price >= p.regularPrice || typeof p.promotionEndsAt !== "string" || !Number.isFinite(Date.parse(p.promotionEndsAt)))) return null;
  const image = typeof p.image === "string" && /^https?:\/\//i.test(p.image) ? p.image.slice(0, 4096) : "";
  return {
    id: p.id, name: p.name.slice(0, 300), price: p.price, regularPrice: p.regularPrice,
    priceStatus: p.priceStatus, promotionEndsAt: p.priceStatus === "promotion" ? p.promotionEndsAt : undefined,
    oldPrice: typeof p.oldPrice === "number" && Number.isFinite(p.oldPrice) && p.oldPrice > p.price ? p.oldPrice : undefined,
    stock: p.stock, productType: p.productType, image, images: image ? [image] : [],
    sellerId: typeof p.sellerId === "string" ? p.sellerId : undefined,
    category: typeof p.category === "string" ? p.category.slice(0, 100) : undefined,
  };
}

export function decodeShopping(raw: string | null): ShoppingState {
  const result = emptyShopping();
  if (raw === null) return result;
  try {
    const obj = JSON.parse(raw);
    if (!obj || obj.version !== 1) return result;
    if (Array.isArray(obj.cart)) for (const row of obj.cart.slice(0, MAX_LINES)) {
      const p = safeSnapshot(row?.product);
      if (p?.productType === "marketplace" && Number.isSafeInteger(row.qty) && row.qty > 0 && row.qty <= MAX_QTY &&
          !result.cart.some((x) => x.product.id === p.id)) result.cart.push({ product: p, qty: row.qty });
    }
    if (Array.isArray(obj.wishlist)) for (const row of obj.wishlist.slice(0, MAX_LINES)) {
      const p = safeSnapshot(row);
      if (p && !result.wishlist.some((x) => x.id === p.id)) result.wishlist.push(p);
    }
  } catch { return emptyShopping(); }
  return result;
}

export function encodeShopping(state: ShoppingState): string { return JSON.stringify({ version: 1, ...state }); }

export function currentPrice(p: Product, now = Date.now()): boolean {
  return !!safeSnapshot(p) && (p.priceStatus !== "promotion" || Date.parse(p.promotionEndsAt ?? "") > now);
}
export function purchasable(p: Product, qty: number, now = Date.now()): boolean {
  return p.productType === "marketplace" && currentPrice(p, now) && Number.isSafeInteger(qty) &&
    qty > 0 && qty <= MAX_QTY && qty <= p.stock;
}

export function addLine(state: ShoppingState, product: Product, now = Date.now()): ShoppingState {
  const p = safeSnapshot(product);
  if (!p) return state;
  const existing = state.cart.find((x) => x.product.id === p.id);
  const qty = (existing?.qty ?? 0) + 1;
  if (!purchasable(p, qty, now) || (!existing && state.cart.length >= MAX_LINES)) return state;
  return { ...state, cart: existing ? state.cart.map((x) => x.product.id === p.id ? { product: p, qty } : x) : [...state.cart, { product: p, qty }] };
}

export function changeQty(state: ShoppingState, id: string, qty: number, live?: Product, now = Date.now()): ShoppingState {
  const old = state.cart.find((x) => x.product.id === id);
  if (!old || !Number.isSafeInteger(qty) || qty < 0 || qty === old.qty) return state;
  if (qty === 0) return { ...state, cart: state.cart.filter((x) => x.product.id !== id) };
  if (qty > old.qty && (!live || live.id !== id || !purchasable(live, qty, now))) return state;
  const p = live?.id === id ? safeSnapshot(live) : null;
  return { ...state, cart: state.cart.map((x) => x.product.id === id ? { product: p ?? x.product, qty } : x) };
}

export function saveWish(state: ShoppingState, product: Product): ShoppingState {
  const p = safeSnapshot(product);
  if (!p || state.wishlist.length >= MAX_LINES || state.wishlist.some((x) => x.id === p.id)) return state;
  return { ...state, wishlist: [p, ...state.wishlist] };
}
export function removeWish(state: ShoppingState, id: string): ShoppingState {
  return state.wishlist.some((p) => p.id === id) ? { ...state, wishlist: state.wishlist.filter((p) => p.id !== id) } : state;
}
export function restoreLine(state: ShoppingState, line: CartLine): ShoppingState {
  if (state.cart.some((x) => x.product.id === line.product.id) || state.cart.length >= MAX_LINES) return state;
  return { ...state, cart: [...state.cart, line] };
}
export function cartCount(state: ShoppingState): number { return state.cart.reduce((sum, line) => sum + line.qty, 0); }

export type LiveStatus = "checking" | "unconfirmed" | "unavailable" | "out-of-stock" | "stock-changed" | "ready";
export function lineStatus(live: Product | undefined, qty: number, confirmed: boolean, checking: boolean, now = Date.now()): LiveStatus {
  if (!confirmed) return checking ? "checking" : "unconfirmed";
  if (!live || !currentPrice(live, now) || live.productType !== "marketplace") return "unavailable";
  if (live.stock <= 0) return "out-of-stock";
  if (!purchasable(live, qty, now)) return "stock-changed";
  return "ready";
}

/** No subtotal is presented as current unless every item is independently confirmed. Integer pesewas avoid rounding drift. */
export function confirmedSubtotal(lines: CartLine[], live: ReadonlyMap<string, Product>, confirmed: boolean, now = Date.now()): number | null {
  if (!confirmed) return null;
  let pesewas = 0;
  for (const line of lines) {
    const p = live.get(line.product.id);
    if (!p || lineStatus(p, line.qty, true, false, now) !== "ready") return null;
    pesewas += Math.round(p.price * 100) * line.qty;
    if (!Number.isSafeInteger(pesewas)) return null;
  }
  return pesewas / 100;
}
