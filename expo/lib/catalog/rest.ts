import { BACKEND_PUBLIC_KEY, BACKEND_URL } from "@/lib/config";

// Read-only access to Kivora's public catalogue over Lovable Cloud's data API.
// Every request carries only the publishable key, so the database's access rules decide what comes back.

const HEADERS = { apikey: BACKEND_PUBLIC_KEY, Authorization: `Bearer ${BACKEND_PUBLIC_KEY}`, Accept: "application/json" };
const TIMEOUT_MS = 20_000;

export class CatalogError extends Error {
  constructor(public status: number) {
    super(`Catalogue request failed (${status})`);
  }
}

async function send(path: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, TIMEOUT_MS);
  signal?.addEventListener("abort", abort);
  try {
    const response = await fetch(`${BACKEND_URL}/rest/v1/${path}`, { ...init, signal: controller.signal });
    if (!response.ok) throw new CatalogError(response.status);
    return response;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

/** Rows of a table or view. `total` is the exact number of matching rows when `count` is asked for. */
export async function readRows<T>(table: string, query: string, options: { signal?: AbortSignal; count?: boolean } = {}): Promise<{ rows: T[]; total: number | null }> {
  const response = await send(`${table}?${query}`, { headers: options.count ? { ...HEADERS, Prefer: "count=exact" } : HEADERS }, options.signal);
  const rows = (await response.json()) as T[];
  const range = response.headers.get("content-range");
  const total = range ? Number(range.split("/")[1]) : Number.NaN;
  return { rows, total: Number.isSafeInteger(total) ? total : null };
}

/** Calls one of the database's public read functions. */
export async function callFunction<T>(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await send(`rpc/${name}`, { method: "POST", headers: { ...HEADERS, "Content-Type": "application/json" }, body: JSON.stringify(args) }, signal);
  return (await response.json()) as T;
}
