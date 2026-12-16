import { Image } from "expo-image";
import { View } from "react-native";

import { Text } from "@/components/ui/Text";

/** The Kivora mark and name, as the website's header sets them. */
export function BrandHeader() {
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="Kivora" className="min-h-[44px] flex-row items-center gap-stack px-item">
      <Image source={require("../../assets/brand/mark.png")} contentFit="contain" style={{ width: 30, height: 34 }} />
      <Text className="font-ui-bold text-[26px] leading-[32px] tracking-tight">Kivora</Text>
    </View>
  );
}
