import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { toProduct, type PricedRow, type Product } from "@/lib/catalog/pricing";
import { isProductId, PRICED_FIELDS } from "@/lib/catalog/queries";
import { readRows } from "@/lib/catalog/rest";
import { currentPrice, safeSnapshot } from "./model";

export function useShoppingClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    const sub = AppState.addEventListener("change", () => setNow(Date.now()));
    return () => { clearInterval(timer); sub.remove(); };
  }, []);
  return now;
}

/** Only approved rows are read. Absence is meaningful only after every batch succeeds. */
export function useLiveSavedProducts(ids: string[], active: boolean) {
  const unique = [...new Set(ids.filter(isProductId))].sort();
  const query = useQuery({
    queryKey: ["products", "saved-items", unique],
    enabled: active && unique.length > 0,
    staleTime: 0,
    refetchInterval: active ? 30_000 : false,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    queryFn: async ({ signal }) => {
      const products: Product[] = [];
      for (let offset = 0; offset < unique.length; offset += 40) {
        const list = unique.slice(offset, offset + 40);
        const filter = "select=" + PRICED_FIELDS + "&approval_status=eq.approved&id=" + encodeURIComponent("in.(" + list.join(",") + ")");
        const { rows, total } = await readRows<PricedRow>("storefront_product_prices", filter, { signal, count: true });
        if (total !== rows.length) throw new Error("Incomplete saved product read");
        for (const row of rows) {
          try {
            const p = safeSnapshot(toProduct(row));
            if (p && list.includes(p.id)) products.push(p);
          } catch { /* An invalid or unpriced row cannot be offered for purchase. */ }
        }
      }
      return products;
    },
  });
  const { refetch } = query;
  const hasItems = unique.length > 0;
  const key = unique.join(",");
  useFocusEffect(useCallback(() => { if (active && hasItems) void refetch(); }, [active, hasItems, key, refetch]));
  const now = useShoppingClock();
  const confirmed = query.isSuccess && !query.isFetching && now - query.dataUpdatedAt <= 45_000;
  const byId = new Map((query.data ?? []).map((p) => [p.id, p]));
  const expired = (query.data ?? []).some((p) => p.priceStatus === "promotion" && !currentPrice(p, now));
  useEffect(() => { if (expired && active) void refetch(); }, [expired, active, refetch]);
  return { byId, confirmed, checking: query.isFetching || query.isPending, now, refetch, refreshing: query.isRefetching };
}
