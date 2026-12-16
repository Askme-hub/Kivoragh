import { test } from "bun:test";
import assert from "node:assert/strict";
import type { Product } from "../catalog/pricing";
import { addLine, cartCount, changeQty, confirmedSubtotal, decodeShopping, emptyShopping, encodeShopping, lineStatus, removeWish, restoreLine, saveWish } from "./model";

const now = Date.parse("2026-12-15T12:00:00Z");
const p: Product = { id: "92ae23b0-0c0c-4c05-8578-c6b34d870c97", name: "Real product", price: 12.55, regularPrice: 12.55, priceStatus: "regular", stock: 2, image: "https://example.test/p.jpg", images: [], productType: "marketplace" };

test("adds one line and increments to stock limit only", () => {
  const a = addLine(emptyShopping(), p, now);
  const b = addLine(a, p, now);
  assert.equal(b.cart.length, 1);
  assert.equal(cartCount(b), 2);
  assert.equal(addLine(b, p, now), b);
});
test("food and invalid stock never enter marketplace cart", () => {
  const a = emptyShopping();
  for (const product of [{ ...p, productType: "food" as const }, { ...p, stock: 0 }, { ...p, stock: 1.5 }, { ...p, stock: NaN }]) assert.equal(addLine(a, product, now), a);
});
test("expired promotions refuse add, current ones work", () => {
  const promo = { ...p, price: 10, regularPrice: 12.55, priceStatus: "promotion" as const, promotionEndsAt: new Date(now + 1000).toISOString() };
  const a = emptyShopping();
  assert.equal(cartCount(addLine(a, promo, now)), 1);
  assert.equal(addLine(a, promo, now + 1000), a);
});
test("increases need a matching live product, decreases do not", () => {
  const a = addLine(emptyShopping(), p, now);
  assert.equal(changeQty(a, p.id, 2), a);
  assert.equal(changeQty(a, p.id, 2, { ...p, stock: 1 }, now), a);
  assert.equal(changeQty(a, p.id, 2, { ...p, id: "bad" }, now), a);
  const b = changeQty(a, p.id, 2, p, now);
  assert.equal(cartCount(b), 2);
  assert.equal(cartCount(changeQty(b, p.id, 1)), 1);
  assert.equal(changeQty(b, p.id, 0).cart.length, 0);
});
test("safe quantity undo never duplicates a newly added item", () => {
  const a = addLine(emptyShopping(), p, now);
  const removed = changeQty(a, p.id, 0);
  assert.equal(cartCount(restoreLine(removed, a.cart[0])), 1);
  assert.equal(restoreLine(a, a.cart[0]), a);
});
test("wishlist saves, removes and restores, without duplicates", () => {
  const a = saveWish(emptyShopping(), p);
  assert.equal(saveWish(a, p), a);
  const removed = removeWish(a, p.id);
  assert.equal(removed.wishlist.length, 0);
  assert.equal(saveWish(removed, p).wishlist.length, 1);
});
test("stored cart and favourites survive encoding and decoding", () => {
  const a = saveWish(addLine(emptyShopping(), p, now), p);
  const b = decodeShopping(encodeShopping(a));
  assert.equal(cartCount(b), 1);
  assert.equal(b.wishlist[0].id, p.id);
  assert.equal(b.cart[0].product.price, p.price);
});
test("corrupt snapshots, duplicate IDs and impossible quantities are dropped", () => {
  assert.deepEqual(decodeShopping("not JSON"), emptyShopping());
  const a = decodeShopping(JSON.stringify({ version: 1, cart: [{product: p, qty: 1}, {product: p, qty: 2}, {product: {...p, id: "bad"}, qty: 1}, {product: p, qty: -3}], wishlist: [p, p, {...p, price: -1}] }));
  assert.equal(a.cart.length, 1);
  assert.equal(a.wishlist.length, 1);
});
test("confirmed subtotal uses current prices and exact pesewas", () => {
  const a = addLine(addLine(emptyShopping(), p, now), p, now);
  assert.equal(confirmedSubtotal(a.cart, new Map([[p.id, p]]), true, now), 25.1);
  const repriced = { ...p, price: 9.99, regularPrice: 9.99 };
  assert.equal(confirmedSubtotal(a.cart, new Map([[p.id, repriced]]), true, now), 19.98);
});
test("unconfirmed or unavailable product never contributes a current subtotal", () => {
  const a = addLine(emptyShopping(), p, now);
  assert.equal(confirmedSubtotal(a.cart, new Map([[p.id, p]]), false, now), null);
  assert.equal(confirmedSubtotal(a.cart, new Map(), true, now), null);
  assert.equal(lineStatus(undefined, 1, false, true, now), "checking");
  assert.equal(lineStatus(undefined, 1, false, false, now), "unconfirmed");
  assert.equal(lineStatus(undefined, 1, true, false, now), "unavailable");
});
test("quantity and price changes stay visible without silently removing items", () => {
  const a = addLine(addLine(emptyShopping(), p, now), p, now);
  assert.equal(lineStatus({...p, stock: 1}, 2, true, false, now), "stock-changed");
  assert.equal(lineStatus({...p, stock: 0}, 2, true, false, now), "out-of-stock");
  assert.equal(confirmedSubtotal(a.cart, new Map([[p.id, {...p, stock: 1}]]), true, now), null);
  assert.equal(cartCount(a), 2);
});
test("expired saved promotion does not count towards total", () => {
  const promo = {...p, price: 10, priceStatus: "promotion" as const, promotionEndsAt: new Date(now + 500).toISOString()};
  const a = addLine(emptyShopping(), promo, now);
  assert.equal(confirmedSubtotal(a.cart, new Map([[p.id, promo]]), true, now + 500), null);
});
