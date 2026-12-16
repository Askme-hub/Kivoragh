import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable } from "react-native";
import { Text } from "@/components/ui/Text";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

/** Search opens the existing real catalogue search screen. */
export function SearchPill({compact=false}:{compact?:boolean}) {
  const colors=useThemeColors();
  return <Pressable accessibilityRole="search" accessibilityLabel="Search Kivora" onPress={()=>router.push("/search")}
    className={`min-h-[48px] flex-row items-center gap-stack rounded-[16px] bg-muted px-item active:opacity-80 ${compact?"flex-1":"mx-item"}`}>
    <SymbolView {...symbolProps("magnifyingglass")} size={22} tintColor={colors.foreground}/>
    <Text numberOfLines={1} className="flex-1 text-[16px] leading-[22px] text-muted-foreground">Search on Kivora</Text>
  </Pressable>;
}
