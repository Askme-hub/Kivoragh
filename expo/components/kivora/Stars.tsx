import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

// The website's star gold; legible on both grounds.
export const STAR = "#efa91b";

/** Five stars filled to the nearest whole rating. */
export function Stars({ rating, size = 14 }: { rating: number; size?: number }) {
  const colors = useThemeColors();
  const filled = Math.round(rating);
  return (
    <View accessible accessibilityLabel={`${rating.toFixed(1)} out of 5`} className="flex-row gap-[1px]">
      {[1, 2, 3, 4, 5].map((n) => (
        <SymbolView key={n} {...symbolProps("star.fill")} size={size} tintColor={n <= filled ? STAR : colors.border} />
      ))}
    </View>
  );
}
