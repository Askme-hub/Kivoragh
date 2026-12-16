import { useQuery } from "@tanstack/react-query";
import { authClient } from "@/lib/auth/client";
import { BACKEND_PUBLIC_KEY, BACKEND_URL } from "@/lib/config";
import { displayName, ownedQuery, ownedRows, PAGE_SIZE, type Address, type Order } from "./model";
import { FOOD_DETAIL_FIELDS, ORDER_DETAIL_FIELDS, isOrderId, type OrderDetail, type FoodDetails } from "./detail-model";
import { addressValues, addressWriteQuery, type AddressDraft } from "./address-model";
import { walletBalance, referralCode, referralEvents } from "./rewards-model";

async function accountRequest(userId: string, resource: string, query: string, signal?: AbortSignal, mutation?: { method: "PATCH" | "POST" | "DELETE"; body?: object }): Promise<unknown> {
  const { data, error } = await authClient.getSession();
  if (error || !data.session || data.session.user.id !== userId) throw new Error("Account session unavailable");
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(abort, 20_000);
  try {
    const response = await fetch(BACKEND_URL + "/rest/v1/" + resource + "?" + query, {
      method: mutation?.method ?? "GET",
      headers: {
        apikey: BACKEND_PUBLIC_KEY, Authorization: "Bearer " + data.session.access_token,
        Accept: "application/json",
        ...(mutation ? { "Content-Type": "application/json", Prefer: "return=representation" } : {}),
      },
      signal: controller.signal,
      ...(mutation?.body ? { body: JSON.stringify(mutation.body) } : {}),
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
  const result = await accountRequest(userId, "profiles", "id=eq." + encodeURIComponent(userId) + "&select=id,display_name", undefined, { method: "PATCH", body: { display_name: name } });
  if (!Array.isArray(result) || result.length !== 1 || result[0]?.id !== userId || result[0]?.display_name !== name) {
    throw new Error("Profile update was not confirmed");
  }
}
export function useAddresses(userId: string, page: number) {
  return useQuery({
    queryKey: ["private", "addresses", userId, page],
    queryFn: async ({ signal }) => {
      const query = ownedQuery("id,user_id,label,full_name,phone,region,city,address,notes,delivery_type,is_default,latitude,longitude,pickup_station,updated_at", userId, "is_default.desc,created_at.desc,id.desc", page);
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


export function useOrderDetail(userId: string, orderId: string) {
  return useQuery({
    queryKey: ["private", "order-detail", userId, orderId],
    enabled: isOrderId(orderId),
    queryFn: async ({ signal }) => {
      if (!isOrderId(userId) || !isOrderId(orderId)) throw new Error("Invalid order");
      const query = "select=" + encodeURIComponent(ORDER_DETAIL_FIELDS) + "&user_id=eq." + encodeURIComponent(userId) + "&id=eq." + encodeURIComponent(orderId) + "&limit=1";
      const rows = ownedRows<OrderDetail>(await accountRequest(userId, "orders", query, signal), userId);
      if (!rows.length) return null;
      if (rows.length !== 1 || rows[0].id !== orderId) throw new Error("Unexpected order");
      const row = rows[0];
      const food = await accountRequest(userId, "food_order_details", "select=" + encodeURIComponent(FOOD_DETAIL_FIELDS) + "&order_id=eq." + encodeURIComponent(orderId) + "&limit=1", signal);
      if (!Array.isArray(food) || food.length > 1 || food.some(r => !r || r.order_id !== orderId || typeof r.status !== "string")) throw new Error("Invalid food order");
      const foodRecord = (food[0] ?? null) as FoodDetails | null;
      return { ...row, food: foodRecord, foodStatus: foodRecord?.status };
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: 15_000,
  });
}


export function useAddressDetail(userId: string, addressId: string) {
  return useQuery({
    queryKey: ["private", "address-detail", userId, addressId],
    enabled: isOrderId(addressId),
    queryFn: async ({signal}) => {
      if (!isOrderId(userId) || !isOrderId(addressId)) throw new Error("Invalid address");
      const query = "select=id,user_id,label,full_name,phone,region,city,address,notes,delivery_type,is_default,latitude,longitude,pickup_station,updated_at&id=eq." + encodeURIComponent(addressId) + "&user_id=eq." + encodeURIComponent(userId) + "&limit=1";
      const rows = ownedRows<Address>(await accountRequest(userId,"addresses",query,signal),userId);
      if (rows.length > 1 || (rows.length && rows[0].id !== addressId)) throw new Error("Unexpected address");
      return rows[0] ?? null;
    },
    staleTime: 0,
    refetchOnMount: "always",
  });
}
export async function saveAddress(userId: string, draft: AddressDraft, original?: Address | null) {
  if (!isOrderId(userId)) throw new Error("Invalid session");
  const fields = addressValues(draft,original);
  const query = original ? addressWriteQuery(userId,original) : "select=id,user_id";
  const result = await accountRequest(userId,"addresses",query,undefined, original
    ? { method:"PATCH",body:fields }
    : { method:"POST",body:{...fields,user_id:userId,delivery_type:"door",pickup_station:null,is_default:false} });
  const rows = ownedRows<{id:string;user_id:string}>(result,userId);
  if (rows.length !== 1 || !isOrderId(rows[0].id) || (original && rows[0].id !== original.id)) throw new Error("Address update was not confirmed");
}
export async function deleteAddress(userId: string, original: Address) {
  const result = await accountRequest(userId,"addresses",addressWriteQuery(userId,original),undefined,{method:"DELETE"});
  const rows = ownedRows<{id:string;user_id:string}>(result,userId);
  if (rows.length !== 1 || rows[0].id !== original.id) throw new Error("Address removal was not confirmed");
}
export function useWalletBalance(userId: string) {
  return useQuery({
    queryKey:["private","store-credit",userId],
    queryFn:async({signal}) => {
      if (!isOrderId(userId)) throw new Error("Invalid customer");
      const data = await accountRequest(userId,"marketing_wallets","select=user_id,currency,promotional_balance&user_id=eq."+encodeURIComponent(userId)+"&limit=2",signal);
      return walletBalance(data,userId);
    },
    staleTime:0,refetchOnMount:"always",
  });
}
export function useReferralCode(userId: string) {
  return useQuery({
    queryKey:["private","referral-code",userId],
    // The existing authenticated website RPC is idempotent and determines the owner from auth.uid().
    queryFn:async({signal}) => {
      if (!isOrderId(userId)) throw new Error("Invalid customer");
      return referralCode(await accountRequest(userId,"rpc/get_or_create_my_referral_code","",signal,{method:"POST",body:{}}));
    },
    staleTime:60_000,retry:false,
  });
}
export function useReferralProgram(userId: string) {
  return useQuery({
    queryKey:["private","referral-program",userId],
    queryFn:async({signal}) => {
      const result = await accountRequest(userId,"rpc/referral_program_is_enabled","",signal,{method:"POST",body:{}});
      if (typeof result !== "boolean") throw new Error("Referral availability unknown");
      return result;
    },
    staleTime:30_000,refetchOnMount:"always",
  });
}
export function useReferralActivity(userId: string,page: number) {
  return useQuery({
    queryKey:["private","referral-events",userId,page],
    queryFn:async({signal}) => {
      const query = ownedQuery("id,referrer_user_id,referred_user_type,event_type,status,qualification_amount,currency,created_at,qualified_at",userId,"created_at.desc,id.desc",page,"referrer_user_id");
      const rows = referralEvents(await accountRequest(userId,"referral_events",query,signal),userId);
      return {rows:rows.slice(0,PAGE_SIZE),hasMore:rows.length>PAGE_SIZE};
    },
    staleTime:0,refetchOnMount:"always",
  });
}
