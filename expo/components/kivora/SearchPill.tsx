import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable } from "react-native";

import { Text } from "@/components/ui/Text";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

/** The always-visible search pill from the website's header; it opens the search screen. */
export function SearchPill() {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="search"
      accessibilityLabel="Search Kivora"
      onPress={() => router.push("/search")}
      className="mx-item min-h-[48px] flex-row items-center gap-stack rounded-full border-hairline border-border bg-card px-inset active:opacity-80"
    >
      <SymbolView {...symbolProps("magnifyingglass")} size={20} tintColor={colors.primary} />
      <Text className="flex-1 text-[15px] leading-[20px] text-muted-foreground">Search products, brands and categories</Text>
    </Pressable>
  );
}
