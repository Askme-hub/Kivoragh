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
  const live = useLiveSavedProducts(shop.wishlist.map((p) => p.id), shop.wishlistReady);
  return <TabScreen title={shop.wishlist.length ? `Wishlist (${shop.wishlist.length})` : "Wishlist"}
    refreshControl={<RefreshControl refreshing={live.refreshing||shop.wishlistRefreshing} onRefresh={() => { void shop.refreshWishlist(); if (shop.wishlist.length) void live.refetch(); }} tintColor={colors.primary} colors={[colors.primary]} />}>
    {shop.storageError ? <Text className="mx-item mb-item rounded-control bg-card p-item text-[13px] text-destructive">Device storage is unavailable. Changes may not survive closing the app.</Text> : null}
    <View className="mx-item mb-item gap-stack rounded-control bg-card p-item">
      <Text className="text-[13px] text-muted-foreground">{shop.wishlistSignedIn?"Saved to your Kivora account across devices.":"Saved on this device. Sign in to sync your favourites."}</Text>
      {shop.wishlistError?<><Text accessibilityRole="alert" className="text-[13px] text-destructive">{shop.wishlistMessage}</Text><Button variant="tinted" onPress={()=>void shop.refreshWishlist()}>Retry wishlist</Button></>:null}
      {shop.wishlistSignedIn&&shop.localWishCount>0?<><Text className="text-[13px] text-muted-foreground">{shop.localWishCount} existing device favourites. Import only if these are yours.</Text><Button variant="tinted" disabled={!shop.wishlistReady||shop.wishlistBusy} onPress={()=>void shop.importLocalWishes()}>{shop.wishlistBusy?"Importing or saving…":"Import my device favourites"}</Button></>:null}
    </View>
    {shop.wishlistLoading ? <ShoppingLoading /> : shop.wishlistError&&!shop.wishlist.length ? null : !shop.wishlist.length ?
      <EmptyPanel symbol={{ ios: "heart", android: "favorite" }} title="Save your favourites" body="Tap the heart on products you love to keep them handy for later." action={{ label: "Explore Kivora", onPress: () => router.navigate("/") }} /> :
      <View className="gap-item px-item">
        {!live.confirmed && !live.checking ? <View className="gap-stack rounded-control bg-card p-item">
          <Text className="text-[13px] text-muted-foreground">Availability could not be confirmed. Your saved items are still here.</Text>
          <Button variant="tinted" onPress={() => void live.refetch()}>Try again</Button>
        </View> : null}
        {shop.wishlist.map((p) => <WishlistRow key={p.id} saved={p} live={live.byId.get(p.id)} confirmed={live.confirmed} checking={live.checking} now={live.now} />)}
      </View>}
  </TabScreen>;
}

