import { FlatList, View } from "react-native";

import type { Product } from "@/lib/catalog/pricing";
import { space } from "@/lib/theme";

import { ProductCard, ProductCardSkeleton } from "./ProductCard";

const CARD = 148;

/** Products side by side in one swipeable row. */
export function ProductRail({ items }: { items: Product[] }) {
  return (
    <FlatList
      horizontal
      data={items}
      keyExtractor={(product) => product.id}
      renderItem={({ item }) => <ProductCard product={item} width={CARD} />}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: space.item, gap: space.stack }}
    />
  );
}

export function ProductRailSkeleton() {
  return (
    <View className="flex-row gap-stack overflow-hidden px-item">
      {[0, 1, 2].map((n) => (
        <ProductCardSkeleton key={n} width={CARD} />
      ))}
    </View>
  );
}
