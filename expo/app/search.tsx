import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";

import { Chips } from "@/components/kivora/Chips";
import { Notice } from "@/components/kivora/Notice";
import { ProductList } from "@/components/kivora/ProductList";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { flattenListing, useListing, useRefresh } from "@/lib/catalog/hooks";
import { cleanSearch, searchTerms, SORT_LABELS, type CatalogueSort } from "@/lib/catalog/queries";
import { useScreenHeader } from "@/lib/header";
import { readable } from "@/lib/layout";

const SORTS = (Object.keys(SORT_LABELS) as CatalogueSort[]).map((value) => ({ value, label: SORT_LABELS[value] }));

/** Search across product names, categories and descriptions, as the website's search does. */
export default function SearchScreen() {
  const screenHeader = useScreenHeader("Search");
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<CatalogueSort>("newest");

  // Wait for a pause in typing before asking the catalogue.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(cleanSearch(text)), 350);
    return () => clearTimeout(timer);
  }, [text]);

  const active = searchTerms(query).length > 0;
  const listing = useListing({ search: query, sort }, active);
  const { items, total } = flattenListing(listing.data?.pages);
  const refresh = useRefresh();
  const loading = active && listing.isPending;
  const failed = active && listing.isError && !listing.data;

  const header = active ? (
    <View className="gap-item pb-item">
      <Chips label="Sort results" value={sort} onChange={setSort} options={SORTS} />
      <Text className="px-inset text-[13px] leading-[18px] text-muted-foreground">
        {loading ? "Searching…" : failed ? "Unavailable" : total === null ? `${items.length} loaded` : `${total} ${total === 1 ? "result" : "results"} for “${query}”`}
      </Text>
    </View>
  ) : undefined;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <Stack.Screen options={screenHeader} />
      <View className="bg-background px-item pb-stack pt-stack" style={readable}>
        <Input
          autoFocus
          value={text}
          onChangeText={setText}
          placeholder="Search products, brands and categories"
          accessibilityLabel="Search Kivora"
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="while-editing"
          maxLength={120}
          onSubmitEditing={() => setQuery(cleanSearch(text))}
          className="min-h-[48px] rounded-full border-hairline border-border bg-card px-inset"
        />
      </View>
      <ProductList
        items={active ? items : []}
        loading={loading}
        failed={failed}
        onRetry={() => void listing.refetch()}
        empty={
          active ? (
            <Notice message={`Nothing on Kivora matches “${query}”. Try a shorter or different word.`} action={{ label: "Clear search", onPress: () => setText("") }} />
          ) : (
            <Notice message="Type a product, brand or category to search Kivora." />
          )
        }
        header={header}
        onEndReached={() => {
          if (active && listing.hasNextPage && !listing.isFetchingNextPage) void listing.fetchNextPage();
        }}
        loadingMore={listing.isFetchingNextPage}
        moreFailed={listing.isFetchNextPageError}
        refreshing={refresh.refreshing}
        onRefresh={refresh.onRefresh}
      />
    </KeyboardAvoidingView>
  );
}
