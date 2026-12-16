import type { Order, OrderHistory } from "./model";

export type DetailItem = Order["order_items"][number] & {
  price: number; old_price: number | null; fulfillment_status: string; tracking_note: string | null;
};
export type FoodDetails = {
  order_id: string; status: string; fulfillment_method: string; requested_for: string | null;
  preparation_minutes: number; accepted_at: string | null; preparing_at: string | null;
  ready_at: string | null; dispatched_at: string | null; completed_at: string | null;
};
export type OrderDetail = Omit<Order, "order_items"> & {
  order_items: DetailItem[]; payment_method: string; shipping_fee: number; discount: number;
  store_credit_applied: number; amount_paid: number | null; delivery_type: string;
  delivery_name: string | null; delivery_phone: string | null; delivery_address: string | null;
  delivery_city: string | null; delivery_region: string | null; delivery_notes: string | null;
  pickup_station: string | null; food: FoodDetails | null;
};
export const ORDER_DETAIL_FIELDS = "id,user_id,order_number,status,payment_status,payment_method,refund_status,total,item_count,created_at,estimated_delivery_date,cancelled_at,refunded_at,shipping_fee,discount,store_credit_applied,amount_paid,delivery_type,delivery_name,delivery_phone,delivery_address,delivery_city,delivery_region,delivery_notes,pickup_station,order_items(id,name,image_url,qty,price,old_price,fulfillment_status,tracking_note),order_status_history(status,created_at)";
export const FOOD_DETAIL_FIELDS = "order_id,status,fulfillment_method,requested_for,preparation_minutes,accepted_at,preparing_at,ready_at,dispatched_at,completed_at";
export function isOrderId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}
export function paymentLabel(method: string | null | undefined) {
  const labels: Record<string,string> = { moolre:"Mobile Money (Moolre)", momo:"Mobile Money", mobile_money:"Mobile Money", paystack:"Online payment (Paystack)", cod:"Pay on delivery", pay_on_collection:"Pay on collection", store_credit:"Kivora store credit", online:"Online payment" };
  return labels[method || ""] ?? (method ? method.replaceAll("_"," ") : "Not recorded");
}
export function deliveryLabel(type: string | null | undefined, method: string | null | undefined) {
  if (type === "door") return "Door delivery";
  if (type === "pickup") return method === "pay_on_collection" ? "Seller shop pickup" : "Pickup";
  return type ? type.replaceAll("_", " ") : "Not recorded";
}
export function hasMapPin(latitude: unknown, longitude: unknown) {
  return typeof latitude === "number" && Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && typeof longitude === "number" && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}
export function orderSubtotal(total: unknown, delivery: unknown, discount: unknown): number | null {
  if (typeof total !== "number" || typeof delivery !== "number" || typeof discount !== "number"
    || ![total, delivery, discount].every(n => Number.isFinite(n) && n >= 0)) return null;
  const subtotal = total - delivery + discount;
  return subtotal < 0 ? null : subtotal;
}
// Show recorded events only. In particular, do not manufacture missing shipping milestones.
export function recordedTimeline(order: Pick<OrderDetail,"created_at"|"cancelled_at"|"refunded_at"|"order_status_history"|"food">): OrderHistory[] {
  const entries: OrderHistory[] = [];
  const add = (status: string, created_at: unknown) => {
    if (typeof created_at !== "string" || !Number.isFinite(Date.parse(created_at))) return;
    const time = Date.parse(created_at);
    if (!entries.some(e => e.status === status && Date.parse(e.created_at) === time)) entries.push({status,created_at});
  };
  add("order_created",order.created_at);
  for (const e of order.order_status_history ?? []) if (e && typeof e.status === "string") add(e.status,e.created_at);
  add("cancelled",order.cancelled_at); add("refunded",order.refunded_at);
  const f = order.food;
  if (f) {
    add("accepted",f.accepted_at); add("preparing",f.preparing_at); add("ready_for_pickup",f.ready_at);
    add("out_for_delivery",f.dispatched_at); add("completed",f.completed_at);
  }
  return entries.sort((a,b) => Date.parse(b.created_at)-Date.parse(a.created_at));
}
