import { expect, test } from "bun:test";
import { deliveryLabel, hasMapPin, isOrderId, orderSubtotal, paymentLabel, recordedTimeline, ORDER_DETAIL_FIELDS } from "./detail-model";
test("order id must be an exact UUID", () => {
  expect(isOrderId("12345678-1234-1234-1234-123456789012")).toBe(true);
  expect(isOrderId("123&user_id=neq.123")).toBe(false);
  expect(isOrderId(["12345678-1234-1234-1234-123456789012"])).toBe(false);
});
test("payment and delivery labels preserve recorded options", () => {
  expect(paymentLabel("moolre")).toBe("Mobile Money (Moolre)");
  expect(paymentLabel("cod")).toBe("Pay on delivery");
  expect(deliveryLabel("pickup","pay_on_collection")).toBe("Seller shop pickup");
  expect(deliveryLabel("pickup","online")).toBe("Pickup");
  expect(deliveryLabel("door","cod")).toBe("Door delivery");
});
test("subtotal matches website but never guesses missing or invalid values", () => {
  expect(orderSubtotal(120,30,10)).toBe(100);
  expect(orderSubtotal(120,null,10)).toBeNull();
  expect(orderSubtotal(10,20,0)).toBeNull();
  expect(orderSubtotal(100,0,0)).toBe(100);
});
test("map pin data recognizes valid coordinates only", () => {
  expect(hasMapPin(6.2,-2.4)).toBe(true);
  expect(hasMapPin(null,null)).toBe(false);
  expect(hasMapPin(91,0)).toBe(false);
  expect(hasMapPin(0,Infinity)).toBe(false);
});
test("timeline uses recorded timestamps only, deduplicates and sorts latest first", () => {
  const placed = "2026-12-01T00:00:00Z";
  const cancelled = "2026-12-02T00:00:00Z";
  const timeline = recordedTimeline({ created_at: placed, cancelled_at: cancelled, refunded_at: null, food: null,
    order_status_history: [{status:"cancelled",created_at:cancelled},{status:"shipped",created_at:"invalid"}] });
  expect(timeline).toEqual([{status:"cancelled",created_at:cancelled},{status:"order_created",created_at:placed}]);
});
test("order detail excludes sensitive payment and seller-side fields", () => {
  for (const forbidden of ["payment_reference","paystack_access_code","seller_net","escrow_release_at","rider_phone","refund_note"]) expect(ORDER_DETAIL_FIELDS).not.toContain(forbidden);
});
