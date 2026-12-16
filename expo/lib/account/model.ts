// All records are scoped to the customer verified by AuthProvider. The server's
// row-level policies remain the authorization authority; these checks fail closed.
export const PAGE_SIZE = 20;
export type OwnedRow = { id: string; user_id: string };
export type Address = OwnedRow & {
  label: string | null; full_name: string; phone: string; region: string; city: string;
  address: string; notes: string | null; delivery_type: string; is_default: boolean;
  latitude: number | null; longitude: number | null; pickup_station: string | null; updated_at: string | null;
};
export type OrderItem = { id: string; name: string; image_url: string | null; qty: number };
export type OrderHistory = { status: string; created_at: string };
export type Order = OwnedRow & {
  order_number: string; status: string; payment_status: string; refund_status: string;
  total: number; item_count: number; created_at: string; estimated_delivery_date: string | null;
  cancelled_at: string | null; refunded_at: string | null;
  order_items: OrderItem[]; order_status_history: OrderHistory[];
  foodStatus?: string;
};
export function ownedRows<T extends OwnedRow>(data: unknown, userId: string): T[] {
  if (!userId || !Array.isArray(data) || data.some((r) => !r || typeof r.id !== "string" || r.user_id !== userId)) {
    throw new Error("Unexpected account records");
  }
  return data as T[];
}
export function displayName(value: string): string {
  const name = value.trim();
  if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) throw new Error("Enter a name between 1 and 100 characters.");
  return name;
}
export function ownedQuery(select: string, userId: string, order: string, page: number, column = "user_id") {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(userId) || !Number.isSafeInteger(page) || page < 0 || page > 10000) throw new Error("Invalid account query");
  return "select=" + encodeURIComponent(select) + "&" + column + "=eq." + encodeURIComponent(userId)
    + "&order=" + encodeURIComponent(order) + "&limit=" + (PAGE_SIZE + 1) + "&offset=" + (page * PAGE_SIZE);
}
export function foodDisplayStatus(order: Pick<Order, "status" | "foodStatus">) {
  return ["cancelled", "pending_payment"].includes(order.status) ? order.status : order.foodStatus || order.status;
}

