import type { ReactElement } from "react";
import { ActivityIndicator, FlatList, RefreshControl, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { Product } from "@/lib/catalog/pricing";
import { READABLE_WIDTH, readable } from "@/lib/layout";
import { space, useThemeColors } from "@/lib/theme";

import { Notice } from "./Notice";
import { ProductCard, ProductCardSkeleton } from "./ProductCard";

export interface ProductListProps {
  items: Product[];
  /** The first page is still on its way. */
  loading: boolean;
  /** The first page could not be loaded. */
  failed: boolean;
  onRetry: () => void;
  /** Shown once loading is over and nothing matched. */
  empty: ReactElement;
  header?: ReactElement;
  footer?: ReactElement;
  onEndReached?: () => void;
  loadingMore?: boolean;
  /** A later page failed; the rows already loaded stay. */
  moreFailed?: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  /** Padding above the header and below the last row, beyond the list's own. */
  paddingTop?: number;
  paddingBottom?: number;
}

const GAP = space.stack;
const MARGIN = space.item;
const MIN_CARD = 140;

/** The product grid every listing shares: the website's two-up cards, growing to more columns on wide screens. */
export function ProductList(props: ProductListProps) {
  const { items, loading, failed, onRetry, empty, header, footer, onEndReached, loadingMore, moreFailed, refreshing, onRefresh } = props;
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const inner = Math.min(windowWidth, READABLE_WIDTH) - MARGIN * 2;
  const columns = Math.max(1, Math.floor((inner + GAP) / (MIN_CARD + GAP)));
  const cardWidth = (inner - GAP * (columns - 1)) / columns;

  const placeholder = loading ? (
    <View className="flex-row flex-wrap" style={{ gap: GAP, paddingHorizontal: MARGIN }}>
      {Array.from({ length: columns * 3 }, (_, n) => (
        <ProductCardSkeleton key={n} width={cardWidth} />
      ))}
    </View>
  ) : failed ? (
    <Notice message="Products could not be loaded. Check your connection and try again." action={{ label: "Try again", onPress: onRetry }} />
  ) : (
    empty
  );

  const tail = (
    <View className="gap-item pt-item">
      {loadingMore ? <ActivityIndicator color={colors.primary} /> : undefined}
      {moreFailed && !loadingMore && onEndReached ? <Notice message="More products could not be loaded." action={{ label: "Try again", onPress: onEndReached }} /> : undefined}
      {footer}
    </View>
  );

  return (
    <FlatList
      key={columns}
      className="flex-1 bg-background"
      data={loading || failed ? [] : items}
      numColumns={columns}
      keyExtractor={(product) => product.id}
      renderItem={({ item }) => <ProductCard product={item} width={cardWidth} />}
      columnWrapperStyle={columns > 1 ? { gap: GAP, paddingHorizontal: MARGIN } : undefined}
      ItemSeparatorComponent={Separator}
      ListHeaderComponent={header}
      ListEmptyComponent={placeholder}
      ListFooterComponent={tail}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.6}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}
      contentContainerStyle={[readable, { flexGrow: 1, paddingTop: props.paddingTop ?? space.item, paddingBottom: (props.paddingBottom ?? insets.bottom) + space.group }]}
    />
  );
}

function Separator() {
  return <View style={{ height: GAP }} />;
}
