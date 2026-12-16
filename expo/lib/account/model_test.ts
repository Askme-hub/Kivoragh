import { expect, test } from "bun:test";
import { displayName, ownedQuery, ownedRows, foodDisplayStatus } from "./model";
import { customerOrderStatus, orderClosed, orderDate } from "./order-presentation";
const id = "12345678-1234-1234-1234-123456789012";
test("customer records reject missing or different owners", () => {
  expect(ownedRows([{ id: "a", user_id: id }], id)).toHaveLength(1);
  expect(() => ownedRows([{ id: "a", user_id: "other" }], id)).toThrow();
  expect(() => ownedRows([{ id: "a" }], id)).toThrow();
  expect(() => ownedRows(null, id)).toThrow();
});
test("account query includes exact customer and bounded page", () => {
  expect(ownedQuery("id,user_id", id, "id.desc", 2)).toContain("user_id=eq." + id);
  expect(ownedQuery("id,user_id", id, "id.desc", 2)).toContain("limit=21&offset=40");
  expect(() => ownedQuery("id", "a&user_id=neq.a", "id.desc", 0)).toThrow();
  expect(() => ownedQuery("id", id, "id.desc", -1)).toThrow();
});
test("profile save permits a real display name only", () => {
  expect(displayName("  Ama K  ")).toBe("Ama K");
  for (const n of ["", "  ", "a".repeat(101), "a\nb"]) expect(() => displayName(n)).toThrow();
});
test("refunds, failed payments and cancelled orders remain authoritative", () => {
  expect(customerOrderStatus({ status: "delivered", refund_status: "refunded" })).toBe("refunded");
  expect(orderClosed({ status: "delivered", refund_status: "refunded" })).toBe(true);
  expect(customerOrderStatus({ status: "cancelled", payment_status: "failed" })).toBe("cancelled_payment_failed");
  expect(foodDisplayStatus({ status: "cancelled", foodStatus: "preparing" })).toBe("cancelled");
  expect(foodDisplayStatus({ status: "pending_payment", foodStatus: "preparing" })).toBe("pending_payment");
  expect(foodDisplayStatus({ status: "processing", foodStatus: "preparing" })).toBe("preparing");
  expect(orderDate("invalid")).toBeNull();
});
