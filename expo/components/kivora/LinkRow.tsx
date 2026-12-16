import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/Text";
import { useThemeColors } from "@/lib/theme";

export interface LinkRowProps {
  symbol: { ios: SFSymbol; android: AndroidSymbol };
  label: string;
  detail?: string;
  /** Draws the separator above the row; off on the first row of a group. */
  separated?: boolean;
  onPress: () => void;
}

/** A row in a grouped list that takes the person somewhere. */
export function LinkRow({ symbol, label, detail, separated, onPress }: LinkRowProps) {
  const colors = useThemeColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="active:bg-secondary">
      {separated ? <View className="ml-[52px] h-hairline bg-border" /> : null}
      <View className="min-h-[56px] flex-row items-center gap-item px-inset py-stack">
        <SymbolView name={{ ios: symbol.ios, android: symbol.android, web: symbol.android }} size={24} tintColor={colors.primary} />
        <View className="flex-1">
          <Text className="font-ui-medium text-[17px] leading-[22px]">{label}</Text>
          {detail ? <Text className="text-[13px] leading-[18px] text-muted-foreground">{detail}</Text> : null}
        </View>
        <SymbolView name={{ ios: "chevron.right", android: "chevron_right", web: "chevron_right" }} size={18} tintColor={colors.mutedForeground} />
      </View>
    </Pressable>
  );
}
