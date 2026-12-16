import { FlatList, useWindowDimensions, View } from "react-native";
import type { Product } from "@/lib/catalog/pricing";
import { railCardWidth } from "@/lib/storefront-layout";
import { space } from "@/lib/theme";
import { ProductCard, ProductCardSkeleton } from "./ProductCard";

export function ProductRail({items}:{items:Product[]}) {
  const {width}=useWindowDimensions();
  return <FlatList horizontal data={items} keyExtractor={p=>p.id}
    renderItem={({item})=><ProductCard product={item} width={railCardWidth(width)}/>}
    showsHorizontalScrollIndicator={false}
    contentContainerStyle={{paddingHorizontal:space.item,gap:space.stack}}/>;
}
export function ProductRailSkeleton() {
  const {width}=useWindowDimensions();
  return <View className="flex-row gap-stack overflow-hidden px-item">
    {[0,1,2].map(n=><ProductCardSkeleton key={n} width={railCardWidth(width)}/>)}
  </View>;
}
