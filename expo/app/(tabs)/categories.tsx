import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { FlatList, Pressable, RefreshControl, View } from "react-native";

import { Notice } from "@/components/kivora/Notice";
import { RemotePhoto } from "@/components/kivora/RemotePhoto";
import { useTabInsets } from "@/components/kivora/TabScreen";
import { Text } from "@/components/ui/Text";
import { useCategories, useRefresh } from "@/lib/catalog/hooks";
import { readable } from "@/lib/layout";
import { symbolProps } from "@/lib/symbols";
import { space, useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

function Row({ label, image, first, last, accent, onPress }: { label: string; image?: string | null; first?: boolean; last?: boolean; accent?: boolean; onPress: () => void }) {
  const colors = useThemeColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className={cn("mx-item bg-card active:bg-secondary", first && "rounded-t-card", last && "rounded-b-card")}>
      {first ? null : <View className="ml-inset h-hairline bg-border" />}
      <View className="min-h-[68px] flex-row items-center gap-item px-inset py-stack">
        {image !== undefined ? (
          <View className="h-[52px] w-[52px] overflow-hidden rounded-control bg-muted">
            <RemotePhoto uri={image} fit="cover" />
          </View>
        ) : null}
        <Text className={cn("flex-1 text-[17px] leading-[22px]", accent ? "font-ui-bold text-primary" : "font-ui-medium")}>{label}</Text>
        <SymbolView {...symbolProps("chevron.right")} size={18} tintColor={colors.mutedForeground} />
      </View>
    </Pressable>
  );
}

export default function CategoriesScreen() {
  const { top, bottom } = useTabInsets();
  const colors = useThemeColors();
  const { data, isPending, isError, refetch } = useCategories();
  const refresh = useRefresh();
  const categories = data ?? [];

  return (
    <FlatList
      className="flex-1 bg-background"
      data={categories}
      keyExtractor={(category) => category.id}
      renderItem={({ item, index }) => (
        <Row
          label={item.name}
          image={item.image_url}
          first={index === 0}
          last={index === categories.length - 1}
          onPress={() => router.push({ pathname: "/products", params: { category: item.name } })}
        />
      )}
      ListHeaderComponent={
        <View className="gap-item pb-item">
          <Text accessibilityRole="header" className="px-inset font-ui-bold text-[28px] leading-[34px]">
            Categories
          </Text>
          <Row label="All products" accent first last onPress={() => router.push("/products")} />
        </View>
      }
      ListEmptyComponent={
        isPending ? (
          <View className="mx-item gap-stack">
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <View key={n} className="h-[68px] rounded-card bg-muted" />
            ))}
          </View>
        ) : isError ? (
          <Notice message="Categories could not be loaded. Check your connection and try again." action={{ label: "Try again", onPress: () => void refetch() }} />
        ) : (
          <Notice message="Kivora's shop categories will show here once they are added." />
        )
      }
      ListFooterComponent={
        <View className="pt-item">
          <Row label="Food & groceries" accent first last onPress={() => router.push("/food")} />
        </View>
      }
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}
      contentContainerStyle={[readable, { flexGrow: 1, paddingTop: top, paddingBottom: bottom + space.group }]}
    />
  );
}
