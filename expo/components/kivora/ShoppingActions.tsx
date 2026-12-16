import { router } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { Pressable, View } from "react-native";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import type { Product } from "@/lib/catalog/pricing";
import { purchasable } from "@/lib/shopping/model";
import { useShopping } from "@/lib/shopping/provider";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

export function ShoppingIcon({ symbol, label, onPress, disabled = false, selected = false, primary = false }: {
  symbol: SFSymbol; label: string; onPress: () => void; disabled?: boolean; selected?: boolean; primary?: boolean;
}) {
  const colors = useThemeColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected }}
      disabled={disabled} onPress={onPress}
      className={`h-[44px] w-[44px] items-center justify-center rounded-full border-hairline active:opacity-70 ${primary ? "border-primary bg-primary" : "border-border bg-card"} ${disabled ? "opacity-40" : ""}`}>
      <SymbolView {...symbolProps(symbol)} size={21} tintColor={primary ? colors.primaryForeground : selected ? colors.primary : colors.foreground} />
    </Pressable>
  );
}
export function WishButton({ product }: { product: Product }) {
  const shop = useShopping();
  const saved = shop.wishlist.some((p) => p.id === product.id);
  return <ShoppingIcon symbol={saved ? "heart.fill" : "heart"} label={saved ? "Remove from wishlist" : "Save to wishlist"}
    selected={saved} disabled={!shop.wishlistReady || shop.wishlistBusy} onPress={() => shop.toggleWish(product)} />;
}
export function QuickAdd({ product }: { product: Product }) {
  const shop = useShopping();
  const qty = shop.cart.find((x) => x.product.id === product.id)?.qty ?? 0;
  if (product.productType !== "marketplace") return null;
  return <ShoppingIcon symbol="plus" primary label={`Add ${product.name} to cart`} disabled={!shop.ready || !purchasable(product, qty + 1)} onPress={() => shop.add(product)} />;
}
export function ProductActionBar({ product, confirmed }: { product: Product; confirmed: boolean }) {
  const shop = useShopping();
  const qty = shop.cart.find((x) => x.product.id === product.id)?.qty ?? 0;
  const food = product.productType === "food";
  const available = confirmed && purchasable(product, qty + 1);
  return <View className="gap-stack border-t-hairline border-border bg-card px-item py-stack">
    <View className="flex-row items-center gap-stack">
      <WishButton product={product}/>
      {qty>0&&!food?<><View className="flex-row items-center gap-inline rounded-[14px] border-hairline border-border bg-muted p-inline">
        <ShoppingIcon symbol={qty===1?"trash":"minus"} label={qty===1?"Remove from cart":"Decrease quantity"} disabled={!shop.ready} onPress={()=>shop.quantity(product.id,qty-1,product)}/>
        <Text accessibilityLabel={`Quantity ${qty}`} className="min-w-[27px] text-center font-ui-bold text-[16px]">{qty}</Text>
        <ShoppingIcon symbol="plus" primary label="Increase quantity" disabled={!shop.ready||!available} onPress={()=>shop.quantity(product.id,qty+1,product)}/>
      </View><Button variant="tinted" className="flex-1 min-h-[48px]" onPress={()=>router.navigate("/(tabs)/cart")}>View cart</Button></>:
      <Button className={`flex-1 min-h-[48px] ${!available || !shop.ready ? "opacity-50" : ""}`} disabled={!shop.ready||!available} onPress={()=>shop.add(product)}>
        {food?"Food ordering coming later":!confirmed?"Confirming availability":product.stock<=0?"Out of stock":!available?"Unavailable":"Add to cart"}
      </Button>}
    </View>
    {qty>0&&!available?<Text className="text-[12px] text-muted-foreground">Increase unavailable until stock and price are confirmed.</Text>:null}
    {shop.storageError?<Text className="text-[12px] text-destructive">Device storage is unavailable. Changes may not survive closing the app.</Text>:null}
  </View>;
}
