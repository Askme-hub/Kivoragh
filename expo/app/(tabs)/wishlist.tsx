import { router } from "expo-router";
import { RefreshControl, View } from "react-native";
import { EmptyPanel } from "@/components/kivora/EmptyPanel";
import { ShoppingLoading, WishlistRow } from "@/components/kivora/SavedRows";
import { TabScreen } from "@/components/kivora/TabScreen";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useLiveSavedProducts } from "@/lib/shopping/live";
import { useShopping } from "@/lib/shopping/provider";
import { useThemeColors } from "@/lib/theme";

export default function WishlistScreen() {
  const shop = useShopping();
  const colors = useThemeColors();
  const live = useLiveSavedProducts(shop.wishlist.map((p) => p.id), shop.ready);
  return <TabScreen title={shop.wishlist.length ? `Wishlist (${shop.wishlist.length})` : "Wishlist"}
    refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={() => { if (shop.wishlist.length) void live.refetch(); }} tintColor={colors.primary} colors={[colors.primary]} />}>
    {shop.storageError ? <Text className="mx-item mb-item rounded-control bg-card p-item text-[13px] text-destructive">Device storage is unavailable. Changes may not survive closing the app.</Text> : null}
    {!shop.ready ? <ShoppingLoading /> : !shop.wishlist.length ?
      <EmptyPanel symbol={{ ios: "heart", android: "favorite" }} title="Save your favourites" body="Tap the heart on products you love to keep them handy for later." action={{ label: "Explore Kivora", onPress: () => router.navigate("/") }} /> :
      <View className="gap-item px-item">
        <Text className="text-[14px] leading-[20px] text-muted-foreground">Your favourites, saved on this device.</Text>
        {!live.confirmed && !live.checking ? <View className="gap-stack rounded-control bg-card p-item">
          <Text className="text-[13px] text-muted-foreground">Availability could not be confirmed. Your saved items are still here.</Text>
          <Button variant="tinted" onPress={() => void live.refetch()}>Try again</Button>
        </View> : null}
        {shop.wishlist.map((p) => <WishlistRow key={p.id} saved={p} live={live.byId.get(p.id)} confirmed={live.confirmed} checking={live.checking} now={live.now} />)}
      </View>}
  </TabScreen>;
}
