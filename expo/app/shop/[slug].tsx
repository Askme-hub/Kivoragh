import { router, Stack, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { View } from "react-native";

import { Chips } from "@/components/kivora/Chips";
import { EmptyPanel } from "@/components/kivora/EmptyPanel";
import { Notice } from "@/components/kivora/Notice";
import { ProductList } from "@/components/kivora/ProductList";
import { RemotePhoto } from "@/components/kivora/RemotePhoto";
import { VerifiedBadge } from "@/components/kivora/VerifiedBadge";
import { Text } from "@/components/ui/Text";
import { flattenListing, usePublicStore, useListing, useRefresh, useSellerRating, type PublicStore } from "@/lib/catalog/hooks";
import { useScreenHeader } from "@/lib/header";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

type Side = "marketplace" | "food";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function StoreHeader({ store }: { store: PublicStore }) {
  const colors = useThemeColors();
  const rating = useSellerRating(store.user_id);
  const joined = new Date(store.created_at);
  return (
    <View className="mx-item overflow-hidden rounded-card bg-card">
      {store.banner_url ? (
        <View className="bg-muted" style={{ aspectRatio: 3 }}>
          <RemotePhoto uri={store.banner_url} fit="cover" />
        </View>
      ) : null}
      <View className="gap-item p-inset">
        <View className="flex-row items-center gap-item">
          <View className="h-[64px] w-[64px] overflow-hidden rounded-card border-hairline border-border bg-muted">
            <RemotePhoto uri={store.logo_url} fit="cover" />
          </View>
          <View className="flex-1 gap-inline">
            <Text accessibilityRole="header" className="font-ui-bold text-[22px] leading-[28px]">
              {store.shop_name}
            </Text>
            {store.verification_status === "verified" ? <VerifiedBadge /> : null}
          </View>
        </View>
        {store.location ? (
          <View className="flex-row items-start gap-stack">
            <SymbolView {...symbolProps("mappin")} size={18} tintColor={colors.primary} />
            <Text className="flex-1 text-[15px] leading-[20px]">{store.location}</Text>
          </View>
        ) : null}
        {store.bio ? <Text className="text-[15px] leading-[21px] text-muted-foreground">{store.bio}</Text> : null}
        <Text className="text-[13px] leading-[18px] text-muted-foreground">
          {rating.data ? `${rating.data.avg.toFixed(1)}/5 from ${rating.data.count} customer ${rating.data.count === 1 ? "review" : "reviews"}` : rating.isSuccess ? "No seller reviews yet" : ""}
          {Number.isFinite(joined.getTime()) ? `${rating.isSuccess ? " · " : ""}On Kivora since ${MONTHS[joined.getMonth()]} ${joined.getFullYear()}` : ""}
        </Text>
      </View>
    </View>
  );
}

/** A seller's storefront: who they are and what they sell now, shop products and food menu kept apart. */
export default function ShopScreen() {
  const params = useLocalSearchParams<{ slug: string; side?: string }>();
  const slug = typeof params.slug === "string" ? params.slug : undefined;
  const store = usePublicStore(slug);
  const header = useScreenHeader(store.data?.shop_name ?? "Store");
  const [chosen, setChosen] = useState<Side>(params.side === "food" ? "food" : "marketplace");
  const refresh = useRefresh();

  const sellerId = store.data?.user_id;
  const shop = useListing({ sellerId, productType: "marketplace" }, !!sellerId);
  const food = useListing({ sellerId, productType: "food" }, !!sellerId);
  const shopItems = flattenListing(shop.data?.pages);
  const foodItems = flattenListing(food.data?.pages);
  const hasShop = shopItems.items.length > 0;
  const hasFood = foodItems.items.length > 0;
  // Open on the side that has something when the other is empty.
  const side: Side = chosen === "food" ? (shop.isSuccess && food.isSuccess && !hasFood && hasShop ? "marketplace" : "food") : shop.isSuccess && food.isSuccess && !hasShop && hasFood ? "food" : "marketplace";
  const listing = side === "food" ? food : shop;
  const current = side === "food" ? foodItems : shopItems;

  if (store.isPending) {
    return (
      <View className="flex-1 gap-item bg-background p-item">
        <Stack.Screen options={header} />
        <View className="h-[180px] rounded-card bg-muted" />
        <View className="h-[20px] w-[60%] rounded-full bg-muted" />
        <View className="h-[14px] w-[40%] rounded-full bg-muted" />
      </View>
    );
  }
  if (!store.data) {
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={header} />
        <EmptyPanel
          symbol={{ ios: "storefront", android: "storefront" }}
          title={store.isError ? "Store unavailable" : "Store not found"}
          body={store.isError ? "We could not load this store. Check your connection and try again." : "This store is not open on Kivora right now."}
          action={store.isError ? { label: "Try again", onPress: () => void store.refetch() } : { label: "Continue shopping", onPress: () => router.replace("/") }}
        />
      </View>
    );
  }

  const top = (
    <View className="gap-item pb-item">
      <StoreHeader store={store.data} />
      {hasShop && hasFood ? (
        <Chips
          label="What to browse"
          value={side}
          onChange={setChosen}
          options={[
            { value: "marketplace", label: "Products" },
            { value: "food", label: "Food menu" },
          ]}
        />
      ) : null}
      {current.total !== null && current.total > 0 ? (
        <Text className="px-inset text-[13px] leading-[18px] text-muted-foreground">
          {current.total} {side === "food" ? (current.total === 1 ? "menu item" : "menu items") : current.total === 1 ? "product" : "products"} available
        </Text>
      ) : null}
    </View>
  );

  return (
    <>
      <Stack.Screen options={header} />
      <ProductList
        items={current.items}
        loading={listing.isPending}
        failed={listing.isError && !listing.data}
        onRetry={() => void listing.refetch()}
        empty={<Notice message="This store has nothing available to buy right now." />}
        header={top}
        onEndReached={() => {
          if (listing.hasNextPage && !listing.isFetchingNextPage) void listing.fetchNextPage();
        }}
        loadingMore={listing.isFetchingNextPage}
        moreFailed={listing.isFetchNextPageError}
        refreshing={refresh.refreshing}
        onRefresh={refresh.onRefresh}
      />
    </>
  );
}
