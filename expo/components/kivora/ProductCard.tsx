import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { memo } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/Text";
import { useProductRating } from "@/lib/catalog/hooks";
import { discountPercent,formatPrice,type Product } from "@/lib/catalog/pricing";
import { symbolProps } from "@/lib/symbols";
import { RemotePhoto } from "./RemotePhoto";
import { QuickAdd,WishButton } from "./ShoppingActions";
import { STAR } from "./Stars";

/** Kivora's image-first card, with the live price, rating and wishlist/cart actions. */
export const ProductCard=memo(function ProductCard({product,width}:{product:Product;width:number}){
  const {data:rating}=useProductRating(product.id);
  const discount=discountPercent(product.price,product.oldPrice);
  return <View className="overflow-hidden rounded-[13px] border-hairline border-border bg-card" style={{width}}>
    <Pressable accessibilityRole="button" accessibilityLabel={`${product.name}, ${formatPrice(product.price)}`}
      onPress={()=>router.push({pathname:"/product/[id]",params:{id:product.id}})} className="active:opacity-80">
      <View className="overflow-hidden border-b-hairline border-border bg-white" style={{aspectRatio:1}}>
        <RemotePhoto uri={product.image}/>
      </View>
      <View className="gap-inline px-stack pb-item pt-stack">
        <Text numberOfLines={2} className="min-h-[40px] text-[15px] leading-[20px]">{product.name}</Text>
        {rating&&rating.count>0?<View className="flex-row items-center gap-inline">
          <SymbolView {...symbolProps("star.fill")} size={15} tintColor={STAR}/>
          <Text className="font-ui-medium text-[12px] leading-[17px]">{rating.avg.toFixed(1)}</Text>
          <Text numberOfLines={1} className="flex-1 text-[12px] leading-[17px] text-muted-foreground">({rating.count})</Text>
        </View>:null}
        <Text className="font-ui-bold text-[19px] leading-[25px]" style={{fontVariant:["tabular-nums"]}}>{formatPrice(product.price)}</Text>
        {product.oldPrice!==undefined?<View className="flex-row flex-wrap items-center gap-inline">
          <Text className="text-[12px] leading-[17px] text-muted-foreground line-through">{formatPrice(product.oldPrice)}</Text>
          {discount>0?<View className="rounded-[5px] bg-[#e1f3e8] px-[6px] py-[3px] dark:bg-[#143c29]">
            <Text className="font-ui-bold text-[12px] leading-[15px] text-[#146c40] dark:text-[#92e1af]">-{discount}%</Text>
          </View>:null}
        </View>:null}
        {product.stock<=5?<Text className="font-ui-medium text-[11px] leading-[15px] text-[#94610c] dark:text-[#f0b54a]">Only {product.stock} left</Text>:null}
      </View>
    </Pressable>
    <View className="absolute left-[5px] top-[5px]"><WishButton product={product}/></View>
    {product.productType==="marketplace"?<View className="absolute right-[5px] top-[5px]"><QuickAdd product={product}/></View>:null}
  </View>;
});
export function ProductCardSkeleton({width}:{width:number}){
  return <View className="overflow-hidden rounded-[13px] border-hairline border-border bg-card" style={{width}}>
    <View className="bg-muted" style={{aspectRatio:1}}/>
    <View className="gap-stack p-stack">
      <View className="h-[12px] w-[90%] rounded-full bg-muted"/>
      <View className="h-[12px] w-[65%] rounded-full bg-muted"/>
      <View className="h-[18px] w-[55%] rounded-full bg-muted"/>
      <View className="h-[12px] w-[40%] rounded-full bg-muted"/>
    </View>
  </View>;
}
