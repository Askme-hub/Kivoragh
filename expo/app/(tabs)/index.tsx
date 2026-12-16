import { router } from "expo-router";
import { FlatList, Pressable, ScrollView, View } from "react-native";

import { BrandHeader } from "@/components/kivora/BrandHeader";
import { EssentialTile } from "@/components/kivora/EssentialTile";
import { FlashBand } from "@/components/kivora/FlashBand";
import { Notice } from "@/components/kivora/Notice";
import { ProductList } from "@/components/kivora/ProductList";
import { PromoSlider } from "@/components/kivora/PromoSlider";
import { RemotePhoto } from "@/components/kivora/RemotePhoto";
import { SearchPill } from "@/components/kivora/SearchPill";
import { SectionHeading } from "@/components/kivora/SectionHeading";
import { useTabInsets } from "@/components/kivora/TabScreen";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useCategories, useProductPreview, useRefresh, type Category } from "@/lib/catalog/hooks";
import { SUPPORT_PHONE, telHref } from "@/lib/config";
import { openExternal } from "@/lib/links";
import { space } from "@/lib/theme";

function openCategory(name: string) {
  router.push({ pathname: "/products", params: { category: name } });
}

function CategoryTile({ category }: { category: Category }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={category.name} onPress={() => openCategory(category.name)} className="w-[104px] gap-stack active:opacity-70">
      <View className="h-[104px] overflow-hidden rounded-card border-hairline border-border bg-muted">
        <RemotePhoto uri={category.image_url} fit="cover" />
      </View>
      <Text numberOfLines={2} className="text-center font-ui-medium text-[13px] leading-[17px]">
        {category.name}
      </Text>
    </Pressable>
  );
}

function CategoryStrip() {
  const { data, isPending, isError, refetch } = useCategories();
  return (
    <View className="mt-group gap-item">
      <SectionHeading title="Shop by category" subtitle="Find what you need, all in one place" onSeeAll={() => router.navigate("/categories")} />
      {isPending ? (
        <View className="flex-row gap-item overflow-hidden px-item">
          {[0, 1, 2, 3].map((n) => (
            <View key={n} className="h-[104px] w-[104px] rounded-card bg-muted" />
          ))}
        </View>
      ) : isError ? (
        <Notice message="Categories could not be loaded." action={{ label: "Try again", onPress: () => void refetch() }} />
      ) : (
        <FlatList
          horizontal
          data={data}
          keyExtractor={(category) => category.id}
          renderItem={({ item }) => <CategoryTile category={item} />}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: space.item, gap: space.item }}
        />
      )}
    </View>
  );
}

export default function HomeScreen() {
  const { top, bottom } = useTabInsets();
  const arrivals = useProductPreview(undefined, 12);
  const refresh = useRefresh();
  const items = arrivals.data ?? [];

  const header = (
    <View className="gap-inset pb-item">
      <BrandHeader />
      <SearchPill />
      <PromoSlider />
      <View className="gap-item">
        <Text accessibilityRole="header" className="px-item font-ui-bold text-[21px] leading-[26px] text-[#b65c09] dark:text-primary">
          Your essentials all in one place
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-item px-item">
          <EssentialTile kind="shop" title="Shop Kivora" caption="Explore products" color="#e9780b" onPress={() => router.navigate("/categories")} />
          <EssentialTile kind="delivery" title="Delivery options" caption="Door or shop pickup" color="#177b69" onPress={() => router.push("/delivery")} />
          <EssentialTile kind="support" title="Call to order" caption="Speak to us" color="#be4e77" onPress={() => openExternal(telHref(SUPPORT_PHONE))} />
          <EssentialTile kind="food" title="Kivora Food" caption="Order local food" color="#a04b12" onPress={() => router.push("/food")} />
        </ScrollView>
      </View>
      <FlashBand />
      <View className="pt-stack">
        <SectionHeading title="New arrivals" subtitle="Fresh finds from Kivora sellers" onSeeAll={() => router.push("/products")} />
      </View>
    </View>
  );

  const footer = (
    <View>
      {items.length ? (
        <Button variant="tinted" className="mx-item min-h-[48px]" onPress={() => router.push("/products")}>
          See all products
        </Button>
      ) : null}
      <CategoryStrip />
    </View>
  );

  return (
    <ProductList
      items={items}
      loading={arrivals.isPending}
      failed={arrivals.isError && !arrivals.data}
      onRetry={() => void arrivals.refetch()}
      empty={<Notice message="No products are available right now. New arrivals from Kivora sellers will show here." />}
      header={header}
      footer={footer}
      refreshing={refresh.refreshing}
      onRefresh={refresh.onRefresh}
      paddingTop={top}
      paddingBottom={bottom}
    />
  );
}
