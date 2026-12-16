import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/Text";
import { countdownLabel, flashOffers, secondsLeft } from "@/lib/catalog/flash";
import { useActiveFlashSale } from "@/lib/catalog/hooks";
import { symbolProps } from "@/lib/symbols";

import { Notice } from "./Notice";
import { ProductRail, ProductRailSkeleton } from "./ProductRail";

/** The crimson flash-sale band: the running sale, its clock and the offers the pricing view confirms. Absent when no sale runs. */
export function FlashBand() {
  const { sale, products } = useActiveFlashSale();
  const current = sale.data;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!current) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [current]);
  const remaining = current ? secondsLeft(current.ends_at, now) : 0;
  const refetchSale = sale.refetch;
  useEffect(() => {
    if (current && remaining === 0) void refetchSale();
  }, [current, remaining, refetchSale]);

  if (!current || remaining === 0 || !current.items.length) return null;
  const offers = flashOffers(current, products.data ?? []);
  if (products.isSuccess && !offers.length) return null;

  return (
    <View className="mx-item gap-item overflow-hidden rounded-hero bg-flash py-inset">
      <View className="flex-row items-center gap-item px-inset">
        <View className="flex-1">
          <Text className="font-ui-bold text-[11px] uppercase leading-[14px] text-white/85" style={{ letterSpacing: 0.6 }}>
            Limited-time deals
          </Text>
          <Text accessibilityRole="header" className="font-ui-bold text-[24px] leading-[30px] text-white">
            {current.title || "Flash Sales"}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Browse all products"
          onPress={() => router.push("/products")}
          className="h-[44px] w-[44px] items-center justify-center rounded-full bg-white/20 active:bg-white/30"
        >
          <SymbolView {...symbolProps("arrow.right")} size={22} tintColor="#ffffff" />
        </Pressable>
      </View>
      <View accessible accessibilityLabel={`Ends in ${countdownLabel(remaining)}`} className="ml-inset flex-row items-center gap-stack self-start rounded-full bg-black/25 px-item py-[6px]">
        <SymbolView {...symbolProps("clock")} size={16} tintColor="#ffffff" />
        <Text className="font-ui-bold text-[14px] leading-[18px] text-white" style={{ fontVariant: ["tabular-nums"] }}>
          {countdownLabel(remaining)}
        </Text>
      </View>
      {products.isPending ? (
        <ProductRailSkeleton />
      ) : products.isError ? (
        <Notice message="Flash sale offers could not be loaded." action={{ label: "Try again", onPress: () => void products.refetch() }} />
      ) : (
        <ProductRail items={offers} />
      )}
    </View>
  );
}
