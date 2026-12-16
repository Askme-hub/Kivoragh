import { router, Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Notice } from "@/components/kivora/Notice";
import { RemotePhoto } from "@/components/kivora/RemotePhoto";
import { VerifiedBadge } from "@/components/kivora/VerifiedBadge";
import { Text } from "@/components/ui/Text";
import { useFoodSellers, useRefresh, type FoodSeller } from "@/lib/catalog/hooks";
import { useScreenHeader } from "@/lib/header";
import { readable } from "@/lib/layout";
import { symbolProps } from "@/lib/symbols";
import { space, useThemeColors } from "@/lib/theme";

function SellerRow({ seller }: { seller: FoodSeller }) {
  const colors = useThemeColors();
  const hours = `${seller.opens_at.slice(0, 5)} – ${seller.closes_at.slice(0, 5)}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${seller.shop_name}, ${seller.is_open_now ? "open now" : "closed"}`}
      onPress={() => router.push({ pathname: "/shop/[slug]", params: { slug: seller.slug, side: "food" } })}
      className="mx-item min-h-[88px] flex-row items-center gap-item rounded-card bg-card p-item active:bg-secondary"
    >
      <View className="h-[64px] w-[64px] overflow-hidden rounded-control bg-muted">
        <RemotePhoto uri={seller.logo_url} fit="cover" />
      </View>
      <View className="flex-1 gap-inline">
        <Text numberOfLines={1} className="font-ui-bold text-[17px] leading-[22px]">
          {seller.shop_name}
        </Text>
        {seller.verification_status === "verified" ? <VerifiedBadge /> : null}
        <Text numberOfLines={1} className="text-[13px] leading-[18px] text-muted-foreground">
          {seller.location ?? seller.business_category ?? "Food seller"}
        </Text>
        <Text className={seller.is_open_now ? "font-ui-medium text-[13px] leading-[18px] text-success" : "font-ui-medium text-[13px] leading-[18px] text-muted-foreground"}>
          {seller.is_open_now ? `Open now · ${hours}` : `Closed · opens ${hours}`}
        </Text>
      </View>
      <SymbolView {...symbolProps("chevron.right")} size={18} tintColor={colors.mutedForeground} />
    </Pressable>
  );
}

/** Kivora Food: local restaurants, food vendors and grocery shops, apart from the main shop. */
export default function FoodScreen() {
  const header = useScreenHeader("Kivora Food");
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const { data, isPending, isError, refetch } = useFoodSellers();
  const refresh = useRefresh();
  return (
    <>
      <Stack.Screen options={header} />
      <FlatList
        className="flex-1 bg-background"
        data={data ?? []}
        keyExtractor={(seller) => seller.user_id}
        renderItem={({ item }) => <SellerRow seller={item} />}
        ItemSeparatorComponent={Gap}
        ListHeaderComponent={
          <Text className="px-inset pb-item text-[15px] leading-[21px] text-muted-foreground">
            Order from local restaurants, food vendors and grocery shops. Choose local delivery or collect at the vendor's shop.
          </Text>
        }
        ListEmptyComponent={
          isPending ? (
            <View className="mx-item gap-stack">
              {[0, 1, 2].map((n) => (
                <View key={n} className="h-[88px] rounded-card bg-muted" />
              ))}
            </View>
          ) : isError ? (
            <Notice message="Food sellers could not be loaded. Check your connection and try again." action={{ label: "Try again", onPress: () => void refetch() }} />
          ) : (
            <Notice message="No food sellers are taking orders on Kivora yet. They will show here as they open." action={{ label: "Browse the shop", onPress: () => router.push("/products") }} />
          )
        }
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}
        contentContainerStyle={[readable, { flexGrow: 1, paddingTop: space.item, paddingBottom: insets.bottom + space.group }]}
      />
    </>
  );
}

function Gap() {
  return <View style={{ height: space.stack }} />;
}
