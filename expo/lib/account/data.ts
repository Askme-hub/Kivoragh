import { useQuery } from "@tanstack/react-query";
import { authClient } from "@/lib/auth/client";
import { BACKEND_PUBLIC_KEY, BACKEND_URL } from "@/lib/config";
import { displayName, ownedQuery, ownedRows, PAGE_SIZE, type Address, type Order } from "./model";

async function accountRequest(userId: string, resource: string, query: string, signal?: AbortSignal, patch?: object): Promise<unknown> {
  const { data, error } = await authClient.getSession();
  if (error || !data.session || data.session.user.id !== userId) throw new Error("Account session unavailable");
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(abort, 20_000);
  try {
    const response = await fetch(BACKEND_URL + "/rest/v1/" + resource + "?" + query, {
      method: patch ? "PATCH" : "GET",
      headers: {
        apikey: BACKEND_PUBLIC_KEY, Authorization: "Bearer " + data.session.access_token,
        Accept: "application/json",
        ...(patch ? { "Content-Type": "application/json", Prefer: "return=representation" } : {}),
      },
      signal: controller.signal,
      ...(patch ? { body: JSON.stringify(patch) } : {}),
    });
    if (!response.ok) throw new Error("Account request unavailable");
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
export async function saveDisplayName(userId: string, input: string) {
  const name = displayName(input);
  // Do not update phone, verification, email, auth metadata or any identity credentials.
  const result = await accountRequest(userId, "profiles", "id=eq." + encodeURIComponent(userId) + "&select=id,display_name", undefined, { display_name: name });
  if (!Array.isArray(result) || result.length !== 1 || result[0]?.id !== userId || result[0]?.display_name !== name) {
    throw new Error("Profile update was not confirmed");
  }
}
export function useAddresses(userId: string, page: number) {
  return useQuery({
    queryKey: ["private", "addresses", userId, page],
    queryFn: async ({ signal }) => {
      const query = ownedQuery("id,user_id,label,full_name,phone,region,city,address,notes,delivery_type,is_default", userId, "is_default.desc,created_at.desc,id.desc", page);
      const rows = ownedRows<Address>(await accountRequest(userId, "addresses", query, signal), userId);
      return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
    },
    staleTime: 0,
    refetchOnMount: "always",
  });
}
export function useOrders(userId: string, page: number) {
  return useQuery({
    queryKey: ["private", "orders", userId, page],
    queryFn: async ({ signal }) => {
      const query = ownedQuery("id,user_id,order_number,status,payment_status,refund_status,total,item_count,created_at,estimated_delivery_date,cancelled_at,refunded_at,order_items(id,name,image_url,qty),order_status_history(status,created_at)", userId, "created_at.desc,id.desc", page);
      const rows = ownedRows<Order>(await accountRequest(userId, "orders", query, signal), userId);
      const orders = rows.slice(0, PAGE_SIZE);
      if (orders.length) {
        const ids = orders.map((o) => o.id);
        if (ids.some((id) => !/^[a-f0-9-]{36}$/i.test(id))) throw new Error("Invalid order records");
        const food = await accountRequest(userId, "food_order_details", "select=order_id,status&order_id=" + encodeURIComponent("in.(" + ids.join(",") + ")"), signal);
        if (!Array.isArray(food) || food.some((r) => !r || !ids.includes(r.order_id) || typeof r.status !== "string")) throw new Error("Invalid food order records");
        const statuses = new Map<string, string>(food.map((r) => [r.order_id, r.status]));
        return { rows: orders.map((o) => ({ ...o, foodStatus: statuses.get(o.id) })), hasMore: rows.length > PAGE_SIZE };
      }
      return { rows: orders, hasMore: false };
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: 15_000,
  });
}
