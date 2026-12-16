import { Image } from "expo-image";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SearchPill } from "./SearchPill";
import { readable } from "@/lib/layout";

/** Fixed Kivora shopping header: the real brand mark and one action to open search. */
export function ShopHeader() {
  const insets=useSafeAreaInsets();
  return <View className="border-b-hairline border-border bg-card" style={{paddingTop:insets.top}}>
    <View className="flex-row items-center gap-item px-item py-stack" style={readable}>
      <Image source={require("../../assets/brand/mark.png")} accessibilityLabel="Kivora" accessible contentFit="contain" style={{width:34,height:40}}/>
      <SearchPill compact/>
    </View>
  </View>;
}
