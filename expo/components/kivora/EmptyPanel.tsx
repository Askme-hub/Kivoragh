import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useThemeColors } from "@/lib/theme";

export interface EmptyPanelProps {
  symbol: { ios: SFSymbol; android: AndroidSymbol };
  title: string;
  body: string;
  action: { label: string; onPress: () => void };
}

/** What a tab shows while it has nothing in it: what will appear, and the way onward. */
export function EmptyPanel({ symbol, title, body, action }: EmptyPanelProps) {
  const colors = useThemeColors();
  return (
    <View className="flex-1 items-center justify-center gap-stack px-group">
      <View className="mb-stack h-[88px] w-[88px] items-center justify-center rounded-full bg-primary-soft">
        <SymbolView name={{ ios: symbol.ios, android: symbol.android, web: symbol.android }} size={40} tintColor={colors.primary} />
      </View>
      <Text accessibilityRole="header" className="text-center font-ui-bold text-[22px] leading-[28px]">
        {title}
      </Text>
      <Text className="text-center text-[15px] leading-[21px] text-muted-foreground">{body}</Text>
      <Button className="mt-item min-h-[48px] self-stretch" onPress={action.onPress}>
        {action.label}
      </Button>
    </View>
  );
}
