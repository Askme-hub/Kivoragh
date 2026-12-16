import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { Chips } from "@/components/kivora/Chips";
import { Notice } from "@/components/kivora/Notice";
import { ProductList } from "@/components/kivora/ProductList";
import { Text } from "@/components/ui/Text";
import { flattenListing, useCategories, useListing, useRefresh, useSubcategories } from "@/lib/catalog/hooks";
import { isProductId, SORT_LABELS, type CatalogueSort } from "@/lib/catalog/queries";
import { useScreenHeader } from "@/lib/header";

const SORTS = (Object.keys(SORT_LABELS) as CatalogueSort[]).map((value) => ({ value, label: SORT_LABELS[value] }));

/** Every product, or one category's, a page at a time. */
export default function ProductsScreen() {
  const params = useLocalSearchParams<{ category?: string; subcategoryId?: string }>();
  const category = typeof params.category === "string" && params.category.trim() ? params.category : undefined;
  const screenHeader = useScreenHeader(category ?? "All products");
  const [sort, setSort] = useState<CatalogueSort>("newest");
  const routeSection=category&&isProductId(params.subcategoryId)?params.subcategoryId:"";
  const [section, setSection] = useState(routeSection);
  useEffect(()=>setSection(routeSection),[category,routeSection]);

  const categories = useCategories();
  const categoryId = category ? categories.data?.find((entry) => entry.name === category)?.id : undefined;
  const sections = useSubcategories(categoryId).data ?? [];

  const listing = useListing({ category, subcategoryId: section || undefined, sort });
  const { items, total } = flattenListing(listing.data?.pages);
  const refresh = useRefresh();
  const loading = listing.isPending;
  const failed = listing.isError && !listing.data;

  const header = (
    <View className="gap-item pb-item">
      {sections.length ? (
        <Chips label="Sections" value={section} onChange={setSection} options={[{ value: "", label: "All" }, ...sections.map((entry) => ({ value: entry.id, label: entry.name }))]} />
      ) : null}
      <Chips label="Sort products" value={sort} onChange={setSort} options={SORTS} />
      <Text className="px-inset text-[13px] leading-[18px] text-muted-foreground">
        {loading ? "Loading products…" : failed ? "Unavailable" : total === null ? `${items.length} loaded` : `${total} ${total === 1 ? "product" : "products"} available`}
      </Text>
    </View>
  );

  return (
    <>
      <Stack.Screen options={screenHeader} />
      <ProductList
        items={items}
        loading={loading}
        failed={failed}
        onRetry={() => void listing.refetch()}
        empty={<Notice message={category ? `No products are available in ${category} right now.` : "No products are available right now."} />}
        header={header}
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

