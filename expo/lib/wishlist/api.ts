// Shared protocol (mirrored in expo/lib/wishlist/api.ts). No service role, no updates.
export type Credentials = { url: string; key: string; token: string; userId: string };
export const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const PAGE = 100;
type Fetcher = typeof fetch;
async function request(c: Credentials, query: string, init: Pick<RequestInit,"method"|"body"> & {headers?:Record<string,string>}, signal?: AbortSignal, fetcher: Fetcher = fetch) {
  if (!isId(c.userId) || !c.token || !c.key || !c.url) throw Error("Account connection unavailable");
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(abort, 20_000);
  try {
    const response = await fetcher(c.url.replace(/\/+$/, "") + "/rest/v1/customer_wishlist_items?" + query, {
      ...init, signal: controller.signal,
      headers: { apikey: c.key, Authorization: "Bearer " + c.token, Accept: "application/json", ...init.headers },
    });
    if (!response.ok) throw Error("Wishlist request failed");
    return init.method === "GET" ? await response.json() : undefined;
  } finally { clearTimeout(timer); signal?.removeEventListener("abort", abort); }
}
export async function listWishlist(c: Credentials, signal?: AbortSignal, fetcher?: Fetcher): Promise<string[]> {
  // Keyset pagination, no implicit server row cap, only this account's rows.
  const ids: string[] = [];
  let after = "";
  for (;;) {
    const query = "select=product_id,user_id&user_id=eq." + encodeURIComponent(c.userId) + "&order=product_id.asc&limit=" + PAGE + (after ? "&product_id=gt." + encodeURIComponent(after) : "");
    const rows: unknown = await request(c, query, { method: "GET" }, signal, fetcher);
    if (!Array.isArray(rows) || rows.length > PAGE) throw Error("Incomplete wishlist");
    for (const row of rows) {
      if (!row || row.user_id !== c.userId || !isId(row.product_id) || row.product_id <= after) throw Error("Invalid wishlist response");
      after = row.product_id;
      ids.push(after);
    }
    // Even if the backend has a lower row cap, continue until no rows remain.
    if (!rows.length) return ids;
  }
}
export async function setWishlist(c: Credentials, id: string, save: boolean, signal?: AbortSignal, fetcher?: Fetcher): Promise<void> {
  if (!isId(id)) throw Error("Invalid product");
  const query = "user_id=eq." + encodeURIComponent(c.userId) + "&product_id=eq." + encodeURIComponent(id);
  if (save) {
    // Idempotent insert only; existing favourites are never updated or overwritten.
    await request(c, "on_conflict=user_id,product_id", {
      method: "POST", headers: { "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({ user_id: c.userId, product_id: id }),
    }, signal, fetcher);
  } else {
    await request(c, query, { method: "DELETE", headers: { Prefer: "return=minimal" } }, signal, fetcher);
  }
}
