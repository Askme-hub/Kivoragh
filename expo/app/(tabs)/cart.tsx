import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { RefreshControl, View } from "react-native";
import { EmptyPanel } from "@/components/kivora/EmptyPanel";
import { CartRow, ShoppingLoading } from "@/components/kivora/SavedRows";
import { TabScreen } from "@/components/kivora/TabScreen";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { formatPrice } from "@/lib/catalog/pricing";
import { useLiveSavedProducts } from "@/lib/shopping/live";
import { confirmedSubtotal } from "@/lib/shopping/model";
import { useShopping } from "@/lib/shopping/provider";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

export default function CartScreen() {
  const shop = useShopping();
  const colors = useThemeColors();
  const live = useLiveSavedProducts(shop.cart.map((line) => line.product.id), shop.ready);
  const subtotal = confirmedSubtotal(shop.cart, live.byId, live.confirmed, live.now);

  return <TabScreen title={shop.count ? `Cart (${shop.count})` : "Cart"}
    refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={() => { if (shop.cart.length) void live.refetch(); }} tintColor={colors.primary} colors={[colors.primary]} />}>
      {shop.storageError ? <Text className="mx-item mb-item rounded-control bg-card p-item text-[13px] text-destructive">Device storage is unavailable. Changes may not survive closing the app.</Text> : null}
      {!shop.ready ? <ShoppingLoading /> : shop.cart.length === 0 ? (
        <EmptyPanel symbol={{ ios: "cart", android: "shopping_cart" }} title="Your cart is empty" body="Discover something you love and add it to your cart." action={{ label: "Start shopping", onPress: () => router.navigate("/") }} />
      ) : <View className="gap-item px-item">
        <View className="flex-row items-center gap-stack rounded-control bg-primary-soft p-item">
          <SymbolView {...symbolProps("bag")} size={23} tintColor={colors.primary} />
          <Text className="flex-1 text-[13px] leading-[19px]">Your items are saved on this device. Stock is not reserved.</Text>
        </View>
        {!live.confirmed ? <View className="gap-stack rounded-control bg-card p-item">
          <Text className="text-[13px] text-muted-foreground">{live.checking ? "Checking your items…" : "Could not confirm current prices and stock. Pull down or try again."}</Text>
          {!live.checking ? <Button variant="tinted" onPress={() => void live.refetch()}>Try again</Button> : null}
        </View> : null}
        {shop.cart.map((line) => <CartRow key={line.product.id} line={line} live={live.byId.get(line.product.id)} confirmed={live.confirmed} checking={live.checking} now={live.now} />)}
        <View className="gap-item rounded-card border-hairline border-border bg-card p-inset">
          <Text accessibilityRole="header" className="font-ui-bold text-[18px]">Order summary</Text>
          <View className="flex-row items-center justify-between gap-item">
            <Text className="text-[14px] text-muted-foreground">Items ({shop.count})</Text>
            <Text className="font-ui-bold text-[20px]">{subtotal === null ? "—" : formatPrice(subtotal)}</Text>
          </View>
          <Text className="text-[13px] leading-[19px] text-muted-foreground">{subtotal === null ? "Confirm availability or adjust quantities to see your subtotal." : "Estimated subtotal before delivery. Final pricing will be confirmed at checkout."}</Text>
          <View className="h-hairline bg-border" />
          <Text className="text-[13px] text-muted-foreground">Checkout is coming in a later update.</Text>
          <Button onPress={() => router.navigate("/")}>Continue shopping</Button>
        </View>
      </View>}
  </TabScreen>;
}
