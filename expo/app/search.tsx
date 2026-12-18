import { router, Stack } from "expo-router";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";

import { Chips } from "@/components/kivora/Chips";
import { Notice } from "@/components/kivora/Notice";
import { RemotePhoto } from "@/components/kivora/RemotePhoto";
import { ProductList } from "@/components/kivora/ProductList";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { flattenListing, useAllSubcategories, useListing, useRefresh } from "@/lib/catalog/hooks";
import { cleanSearch, searchTerms, SORT_LABELS, type CatalogueSort } from "@/lib/catalog/queries";
import { matchingSections, sectionIdsByTerm } from "@/lib/catalog/sections";
import { useScreenHeader } from "@/lib/header";
import { readable } from "@/lib/layout";

const SORTS = (Object.keys(SORT_LABELS) as CatalogueSort[]).map((value) => ({ value, label: SORT_LABELS[value] }));

/** Search across product names, categories, subcategories and descriptions, as the website's search does. */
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

  const terms = searchTerms(query);
  const active = terms.length > 0;
  // Section names are read first; if they cannot be, search the product text alone.
  const all = useAllSubcategories();
  const sections = matchingSections(terms, all.data ?? []);
  const listing = useListing({ search: query, sort, sectionIds: sectionIdsByTerm(terms, all.data ?? []) }, active && !all.isPending);
  const { items, total } = flattenListing(listing.data?.pages);
  const refresh = useRefresh();
  const loading = active && listing.isPending;
  const failed = active && listing.isError && !listing.data;

  const header = active ? (
    <View className="gap-item pb-item">
      {sections.length ? (
        <View className="gap-stack">
          <Text accessibilityRole="header" className="px-inset font-ui-bold text-[15px] leading-[20px]">
            Shop by subcategory
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-stack px-item" keyboardShouldPersistTaps="handled">
            {sections.map((section) => (
              <Pressable
                key={section.id}
                accessibilityRole="button"
                accessibilityLabel={`${section.name} in ${section.group_name || section.category_name}`}
                onPress={() => router.push({ pathname: "/products", params: { category: section.category_name, subcategoryId: section.id } })}
                className="w-[84px] gap-inline active:opacity-70"
              >
                <View className="h-[84px] w-[84px] overflow-hidden rounded-[10px] bg-muted">
                  <RemotePhoto uri={section.image_url} />
                </View>
                <Text numberOfLines={2} className="text-center text-[12px] leading-[16px]">
                  {section.name}
                </Text>
                <Text numberOfLines={1} className="text-center text-[11px] leading-[14px] text-muted-foreground">
                  {section.group_name || section.category_name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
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
