import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, RefreshControl, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyPanel } from "@/components/kivora/EmptyPanel";
import { Notice } from "@/components/kivora/Notice";
import { ProductActionBar } from "@/components/kivora/ShoppingActions";
import { ProductRail, ProductRailSkeleton } from "@/components/kivora/ProductRail";
import { RemotePhoto } from "@/components/kivora/RemotePhoto";
import { SectionHeading } from "@/components/kivora/SectionHeading";
import { Stars } from "@/components/kivora/Stars";
import { VerifiedBadge } from "@/components/kivora/VerifiedBadge";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useProductDetail, useProductPreview, useProductRating, useProductReviews, useRefresh, useSellerBadge, useSellerRating, type Review } from "@/lib/catalog/hooks";
import { discountPercent, formatPrice, type Product } from "@/lib/catalog/pricing";
import { useShoppingClock } from "@/lib/shopping/live";
import { currentPrice } from "@/lib/shopping/model";
import { isProductId } from "@/lib/catalog/queries";
import { useScreenHeader } from "@/lib/header";
import { READABLE_WIDTH, readable } from "@/lib/layout";
import { space, useThemeColors } from "@/lib/theme";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function shortDate(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}` : "";
}

function Gallery({ product }: { product: Product }) {
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, READABLE_WIDTH);
  const [active, setActive] = useState(0);
  const images = product.images;
  if (images.length < 2) {
    return (
      <View className="bg-card" style={{ width, height: width }}>
        <RemotePhoto uri={images[0]} label={product.name} />
      </View>
    );
  }
  return (
    <View className="bg-card">
      <FlatList
        horizontal
        pagingEnabled
        data={images}
        keyExtractor={(uri) => uri}
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(event) => setActive(Math.max(0, Math.min(images.length - 1, Math.round(event.nativeEvent.contentOffset.x / width))))}
        renderItem={({ item, index }) => (
          <View style={{ width, height: width }}>
            <RemotePhoto uri={item} label={`${product.name}, photo ${index + 1} of ${images.length}`} />
          </View>
        )}
      />
      <View accessibilityLabel={`Photo ${active + 1} of ${images.length}`} className="flex-row items-center justify-center gap-stack pb-item">
        {images.map((uri, index) => (
          <View key={uri} className={index === active ? "h-[7px] w-[20px] rounded-full bg-primary" : "h-[7px] w-[7px] rounded-full bg-border"} />
        ))}
      </View>
    </View>
  );
}

function Overview({ product }: { product: Product }) {
  const rating = useProductRating(product.id);
  const discount = discountPercent(product.price, product.oldPrice);
  const category = product.category;
  const count = rating.data?.count ?? 0;
  return (
    <View className="gap-stack bg-card p-inset">
      <Text accessibilityRole="header" className="font-ui-medium text-[20px] leading-[26px]">
        {product.name}
      </Text>
      {category ? (
        <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/products", params: { category } })} className="min-h-[44px] flex-row items-center gap-inline self-start active:opacity-60">
          <Text className="text-[15px] leading-[20px] text-muted-foreground">Category:</Text>
          <Text className="font-ui-medium text-[15px] leading-[20px] text-primary">{category}</Text>
        </Pressable>
      ) : null}
      <View className="flex-row flex-wrap items-center gap-stack">
        <Text className="font-ui-bold text-[28px] leading-[34px]" style={{ fontVariant: ["tabular-nums"] }}>
          {formatPrice(product.price)}
        </Text>
        {product.oldPrice !== undefined ? <Text className="text-[16px] leading-[22px] text-muted-foreground line-through">{formatPrice(product.oldPrice)}</Text> : null}
        {discount > 0 ? (
          <View className="rounded-[6px] bg-[#dff3e4] px-stack py-[2px] dark:bg-[#12331e]">
            <Text className="font-ui-bold text-[14px] leading-[18px] text-[#1c6b38] dark:text-[#7fd69b]">-{discount}%</Text>
          </View>
        ) : null}
      </View>
      <Text className={product.stock <= 0 ? "font-ui-medium text-[15px] leading-[20px] text-destructive" : "font-ui-medium text-[15px] leading-[20px] text-muted-foreground"}>
        {product.stock <= 0 ? "Out of stock" : product.stock <= 5 ? `Only ${product.stock} left in stock` : "In stock"}
      </Text>
      {rating.isSuccess ? (
        <View className="flex-row items-center gap-stack">
          {rating.data ? <Stars rating={rating.data.avg} size={16} /> : null}
          <Text className="flex-1 text-[14px] leading-[18px] text-muted-foreground">{count === 0 ? "No ratings yet" : `${rating.data?.avg.toFixed(1)} · ${count} ${count === 1 ? "rating" : "ratings"}`}</Text>
        </View>
      ) : null}
    </View>
  );
}

function SellerCard({ sellerId }: { sellerId: string }) {
  const { data: seller } = useSellerBadge(sellerId);
  const rating = useSellerRating(sellerId);
  if (!seller) return null;
  const slug = seller.slug;
  return (
    <View className="gap-item bg-card p-inset">
      <Text accessibilityRole="header" className="font-ui-bold text-[17px] leading-[22px]">
        Seller information
      </Text>
      <View className="flex-row items-center gap-item">
        <View className="h-[52px] w-[52px] overflow-hidden rounded-control bg-muted">
          <RemotePhoto uri={seller.logo_url} fit="cover" />
        </View>
        <View className="flex-1 gap-inline">
          <Text className="font-ui-bold text-[17px] leading-[22px]">{seller.shop_name}</Text>
          {seller.verified ? <VerifiedBadge /> : null}
        </View>
      </View>
      <Text className="text-[14px] leading-[19px] text-muted-foreground">
        {rating.isPending ? "Loading rating…" : rating.isError ? "Rating unavailable" : rating.data ? `${rating.data.avg.toFixed(1)}/5 · ${rating.data.count} customer ${rating.data.count === 1 ? "review" : "reviews"}` : "No seller reviews yet"}
      </Text>
      {slug ? (
        <Button variant="tinted" className="min-h-[48px]" onPress={() => router.push({ pathname: "/shop/[slug]", params: { slug } })}>
          Visit store
        </Button>
      ) : null}
    </View>
  );
}

function Related({ product }: { product: Product }) {
  const category = product.category;
  const related = useProductPreview(category, 7, !!category);
  const items = (related.data ?? []).filter((entry) => entry.id !== product.id).slice(0, 6);
  if (!category || (related.isSuccess && !items.length)) return null;
  return (
    <View className="gap-item">
      <SectionHeading title={`More in ${category}`} onSeeAll={() => router.push({ pathname: "/products", params: { category } })} />
      {related.isPending ? <ProductRailSkeleton /> : related.isError ? <Notice message="More products could not be loaded." action={{ label: "Try again", onPress: () => void related.refetch() }} /> : <ProductRail items={items} />}
    </View>
  );
}

function ReviewRow({ review }: { review: Review }) {
  return (
    <View className="gap-stack bg-card px-inset py-item">
      <View className="flex-row items-center gap-stack">
        <Stars rating={review.rating} />
        <Text className="flex-1 text-[13px] leading-[18px] text-muted-foreground">
          {review.verified_purchase ? "Verified purchase · " : ""}
          {shortDate(review.created_at)}
        </Text>
      </View>
      {review.body ? <Text className="text-[15px] leading-[21px]">{review.body}</Text> : null}
      {review.seller_reply ? (
        <View className="gap-inline rounded-control bg-muted p-item">
          <Text className="font-ui-bold text-[13px] leading-[18px]">Seller reply</Text>
          <Text className="text-[14px] leading-[19px]">{review.seller_reply}</Text>
        </View>
      ) : null}
    </View>
  );
}

function Skeleton() {
  return (
    <View className="flex-1 bg-background">
      <View className="bg-muted" style={{ aspectRatio: 1 }} />
      <View className="gap-item bg-card p-inset">
        <View className="h-[20px] w-[75%] rounded-full bg-muted" />
        <View className="h-[14px] w-[35%] rounded-full bg-muted" />
        <View className="h-[28px] w-[50%] rounded-full bg-muted" />
      </View>
    </View>
  );
}

export default function ProductScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = isProductId(params.id) ? params.id : undefined;
  const header = useScreenHeader("Product details");
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const detail = useProductDetail(id);
  const reviews = useProductReviews(detail.data?.id);
  const refresh = useRefresh();
  const product = detail.data;
  const now = useShoppingClock();

  if (id && detail.isPending) {
    return (
      <>
        <Stack.Screen options={header} />
        <Skeleton />
      </>
    );
  }
  if (!product) {
    const failed = !!id && detail.isError;
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={header} />
        <EmptyPanel
          symbol={{ ios: "shippingbox", android: "inventory_2" }}
          title={failed ? "Product unavailable" : "Product not found"}
          body={failed ? "We could not load this product or confirm its current price. Check your connection and try again." : "This item may have been removed or is no longer available."}
          action={failed ? { label: "Try again", onPress: () => void detail.refetch() } : { label: "Continue shopping", onPress: () => router.replace("/") }}
        />
      </View>
    );
  }

  const rows = reviews.data?.pages.flatMap((page) => page.rows) ?? [];
  return (
    <>
      <Stack.Screen options={header} />
      <View className="flex-1 bg-background">
      <FlatList
        className="flex-1 bg-background"
        data={rows}
        keyExtractor={(review) => review.id}
        renderItem={({ item }) => <ReviewRow review={item} />}
        ItemSeparatorComponent={Line}
        ListHeaderComponent={
          <View className="gap-stack">
            <Gallery key={product.id} product={product} />
            <Overview product={product} />
            <View className="gap-stack bg-card p-inset">
              <Text accessibilityRole="header" className="font-ui-bold text-[17px] leading-[22px]">
                Product details
              </Text>
              <Text className="text-[15px] leading-[22px] text-foreground/80">{product.description ?? "No description provided for this product."}</Text>
            </View>
            <View className="bg-card px-inset pt-inset">
              <Text accessibilityRole="header" className="font-ui-bold text-[17px] leading-[22px]">
                Customer reviews
              </Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View className="bg-card px-inset pb-inset pt-stack">
            <Text className="text-[15px] leading-[21px] text-muted-foreground">
              {reviews.isPending ? "Loading reviews…" : reviews.isError ? "Reviews could not be loaded. Pull down to try again." : "No reviews yet for this product."}
            </Text>
          </View>
        }
        ListFooterComponent={
          <View className="gap-stack pt-stack">
            {reviews.hasNextPage ? (
              <Button variant="tinted" className="mx-item min-h-[48px]" disabled={reviews.isFetchingNextPage} onPress={() => void reviews.fetchNextPage()}>
                {reviews.isFetchingNextPage ? "Loading…" : "Show more reviews"}
              </Button>
            ) : null}
            {product.sellerId ? <SellerCard sellerId={product.sellerId} /> : null}
            <View className="pt-item">
              <Related key={product.id} product={product} />
            </View>
          </View>
        }
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}
        contentContainerStyle={[readable, { paddingBottom: space.group }]}
      />
      <View className="bg-card" style={{paddingBottom:insets.bottom}}>
        <View style={readable}>
          <ProductActionBar product={product} confirmed={detail.isSuccess && !detail.isFetching && now - detail.dataUpdatedAt < 90_000 && currentPrice(product, now)}/>
        </View>
      </View>
      </View>
    </>
  );
}

function Line() {
  return (
    <View className="bg-card">
      <View className="ml-inset h-hairline bg-border" />
    </View>
  );
}

