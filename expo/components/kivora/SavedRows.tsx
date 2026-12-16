import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/Text";
import { Button } from "@/components/ui/Button";
import { formatPrice, type Product } from "@/lib/catalog/pricing";
import { currentPrice, lineStatus, purchasable, type CartLine, type LiveStatus } from "@/lib/shopping/model";
import { useShopping } from "@/lib/shopping/provider";
import type { SavedProduct } from "@/lib/wishlist/native";
import { RemotePhoto } from "./RemotePhoto";
import { ShoppingIcon, WishButton } from "./ShoppingActions";

const labels: Record<LiveStatus, string> = {
  checking: "Checking current price and stock…", unconfirmed: "Price and stock not confirmed",
  unavailable: "Currently unavailable", "out-of-stock": "Out of stock", "stock-changed": "Requested quantity is no longer available", ready: "In stock",
};

function ProductLink({ product }: { product: Product }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`View ${product.name}`} onPress={() => router.push({ pathname: "/product/[id]", params: { id: product.id } })}
    className="h-[94px] w-[94px] overflow-hidden rounded-control bg-muted active:opacity-70">
    <RemotePhoto uri={product.image} label={product.name} />
  </Pressable>;
}
function ProductPrice({ product, confirmed }: { product: Product; confirmed: boolean }) {
  return <View className="flex-row flex-wrap items-center gap-stack">
    <Text className="font-ui-bold text-[17px] leading-[22px]">{formatPrice(product.price)}</Text>
    {confirmed && product.oldPrice !== undefined ? <Text className="text-[12px] text-muted-foreground line-through">{formatPrice(product.oldPrice)}</Text> : null}
    {!confirmed ? <Text className="text-[11px] text-muted-foreground">Last known</Text> : null}
  </View>;
}
export function CartRow({ line, live, confirmed, checking, now }: { line: CartLine; live?: Product; confirmed: boolean; checking: boolean; now: number }) {
  const shop = useShopping();
  const product = live ?? line.product;
  const status = lineStatus(live, line.qty, confirmed, checking, now);
  const validPrice = confirmed && !!live && currentPrice(live, now);
  const canIncrease = confirmed && !!live && purchasable(live, line.qty + 1, now);
  return <View className="gap-item rounded-card border-hairline border-border bg-card p-item">
    <View className="flex-row items-start gap-item">
      <ProductLink product={product} />
      <View className="flex-1 gap-inline">
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/product/[id]", params: { id: product.id } })}>
          <Text numberOfLines={2} className="font-ui-medium text-[15px] leading-[20px]">{product.name}</Text>
        </Pressable>
        <ProductPrice product={product} confirmed={validPrice} />
        <Text className={status === "ready" ? "text-[12px] text-muted-foreground" : "text-[12px] text-destructive"}>{labels[status]}</Text>
        {validPrice && live.price !== line.product.price ? <Text className="text-[12px] font-ui-medium text-primary">Price updated</Text> : null}
        {status === "stock-changed" && live ? <Text className="text-[12px] text-muted-foreground">{live.stock} available. Reduce quantity.</Text> : null}
      </View>
    </View>
    <View className="flex-row items-center justify-between gap-stack border-t-hairline border-border pt-stack">
      <View className="flex-row items-center gap-inline">
        <ShoppingIcon symbol={line.qty === 1 ? "trash" : "minus"} label={line.qty === 1 ? "Remove item" : "Decrease quantity"} onPress={() => shop.quantity(product.id, line.qty - 1, live)} />
        <Text accessibilityLabel={`Quantity ${line.qty}`} className="min-w-[32px] text-center font-ui-bold text-[16px]">{line.qty}</Text>
        <ShoppingIcon symbol="plus" label="Increase quantity" disabled={!canIncrease} onPress={() => shop.quantity(product.id, line.qty + 1, live)} />
      </View>
      <View className="flex-1 items-end">
        {status === "ready" && live ? <Text className="font-ui-bold text-[15px]" numberOfLines={1}>{formatPrice(Math.round(live.price * 100) * line.qty / 100)}</Text> : null}
        <Pressable accessibilityRole="button" onPress={() => shop.remove(product.id)} className="min-h-[44px] justify-center">
          <Text className="text-[13px] text-destructive">Remove</Text>
        </Pressable>
      </View>
    </View>
  </View>;
}
export function WishlistRow({ saved, live, confirmed, checking, now }: { saved: SavedProduct; live?: Product; confirmed: boolean; checking: boolean; now: number }) {
  const shop = useShopping();
  const product = live ?? saved;
  const qty = shop.cart.find((x) => x.product.id === product.id)?.qty ?? 0;
  const validPrice = confirmed && !!live && currentPrice(live, now);
  const canAdd = validPrice && purchasable(product, qty + 1, now);
  const food = product.productType === "food";
  return <View className="gap-stack rounded-card border-hairline border-border bg-card p-item">
    <View className="flex-row items-start gap-item">
      <ProductLink product={product} />
      <View className="flex-1 gap-inline">
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/product/[id]", params: { id: product.id } })}>
          <Text numberOfLines={2} className="font-ui-medium text-[15px] leading-[20px]">{product.name}</Text>
        </Pressable>
        {live||!saved.detailsUnavailable?<ProductPrice product={product} confirmed={validPrice} />:null}
        <Text className="text-[12px] text-muted-foreground">{!confirmed ? checking ? "Checking availability…" : "Availability unconfirmed" : !validPrice ? "Currently unavailable" : product.stock <= 0 ? "Out of stock" : food ? "Food ordering coming later" : "In stock"}</Text>
      </View>
      <WishButton product={product} />
    </View>
    <Button variant="tinted" className={canAdd ? "" : "opacity-50"} disabled={!canAdd} onPress={() => shop.add(product)}>
      {food ? "Food ordering coming later" : qty > 0 && canAdd ? "Add another to cart" : canAdd ? "Add to cart" : "Unavailable to add"}
    </Button>
  </View>;
}
export function ShoppingLoading() {
  return <View className="gap-item px-item">{[0, 1, 2].map((n) => <View key={n} className="flex-row gap-item rounded-card bg-card p-item">
    <View className="h-[94px] w-[94px] rounded-control bg-muted" />
    <View className="flex-1 justify-center gap-stack"><View className="h-[16px] w-[85%] rounded-full bg-muted" /><View className="h-[14px] w-[55%] rounded-full bg-muted" /></View>
  </View>)}</View>;
}

