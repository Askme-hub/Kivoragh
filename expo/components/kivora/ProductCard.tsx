import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { memo } from "react";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/Text";
import { useProductRating } from "@/lib/catalog/hooks";
import { discountPercent, formatPrice, type Product } from "@/lib/catalog/pricing";
import { symbolProps } from "@/lib/symbols";

import { RemotePhoto } from "./RemotePhoto";
import { QuickAdd, WishButton } from "./ShoppingActions";
import { STAR } from "./Stars";

/** The website's product card: photo first, then name, price, any real saving, real rating and low stock. */
export const ProductCard = memo(function ProductCard({ product, width }: { product: Product; width: number }) {
  const { data: rating } = useProductRating(product.id);
  const discount = discountPercent(product.price, product.oldPrice);
  return (
    <View className="overflow-hidden rounded-card border-hairline border-border bg-card" style={{ width }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${product.name}, ${formatPrice(product.price)}`}
        onPress={() => router.push({ pathname: "/product/[id]", params: { id: product.id } })}
        className="active:opacity-80"
      >
        <View className="bg-muted" style={{ aspectRatio: 0.94 }}>
          <RemotePhoto uri={product.image} />
        </View>
        <View className="gap-inline p-item">
          <Text numberOfLines={2} className="min-h-[36px] text-[13px] leading-[18px]">
            {product.name}
          </Text>
          <Text className="font-ui-bold text-[17px] leading-[22px]" style={{ fontVariant: ["tabular-nums"] }}>
            {formatPrice(product.price)}
          </Text>
          {product.oldPrice !== undefined ? (
            <View className="flex-row flex-wrap items-center gap-inline">
              <Text className="text-[12px] leading-[16px] text-muted-foreground line-through">{formatPrice(product.oldPrice)}</Text>
              {discount > 0 ? (
                <View className="rounded-[6px] bg-[#dff3e4] px-[6px] py-[2px] dark:bg-[#12331e]">
                  <Text className="font-ui-bold text-[12px] leading-[16px] text-[#1c6b38] dark:text-[#7fd69b]">-{discount}%</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {rating && rating.count > 0 ? (
            <View className="flex-row items-center gap-inline">
              <SymbolView {...symbolProps("star.fill")} size={14} tintColor={STAR} />
              <Text className="font-ui-medium text-[12px] leading-[16px]">{rating.avg.toFixed(1)}</Text>
              <Text className="flex-1 text-[12px] leading-[16px] text-muted-foreground">({rating.count})</Text>
            </View>
          ) : null}
          {product.stock <= 5 ? <Text className="font-ui-medium text-[12px] leading-[16px] text-[#8a5a00] dark:text-[#f0b54a]">Only {product.stock} left</Text> : null}
        </View>
      </Pressable>
      <View className="absolute right-[6px] top-[6px]"><WishButton product={product} /></View>
      {product.productType === "marketplace" ? <View className="absolute right-[6px]" style={{ top: width / 0.94 - 51 }}><QuickAdd product={product} /></View> : null}
    </View>
  );
});

/** The card's shape while products load. */
export function ProductCardSkeleton({ width }: { width: number }) {
  return (
    <View className="overflow-hidden rounded-card border-hairline border-border bg-card" style={{ width }}>
      <View className="bg-muted" style={{ aspectRatio: 0.94 }} />
      <View className="gap-stack p-item">
        <View className="h-[12px] w-[90%] rounded-full bg-muted" />
        <View className="h-[12px] w-[60%] rounded-full bg-muted" />
        <View className="h-[16px] w-[45%] rounded-full bg-muted" />
      </View>
    </View>
  );
}
