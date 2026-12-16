import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { Text } from "@/components/ui/Text";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

/** Shown only for sellers Kivora has verified. */
export function VerifiedBadge() {
  const colors = useThemeColors();
  return (
    <View className="flex-row items-center gap-inline self-start rounded-full bg-primary-soft px-stack py-[3px]">
      <SymbolView {...symbolProps("checkmark.circle.fill")} size={13} tintColor={colors.primary} />
      <Text className="font-ui-bold text-[11px] uppercase leading-[14px] text-primary">Kivora Verified</Text>
    </View>
  );
}
