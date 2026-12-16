import { router } from "expo-router";
import { ScrollView, View } from "react-native";

import { BrandHeader } from "@/components/kivora/BrandHeader";
import { EssentialTile } from "@/components/kivora/EssentialTile";
import { PromoSlider } from "@/components/kivora/PromoSlider";
import { TabScreen } from "@/components/kivora/TabScreen";
import { Text } from "@/components/ui/Text";
import { SUPPORT_PHONE, telHref } from "@/lib/config";
import { openExternal, openSite } from "@/lib/links";

export default function HomeScreen() {
  return (
    <TabScreen>
      <View className="gap-inset">
        <BrandHeader />
        <PromoSlider />
      </View>
      <View className="mt-group gap-item">
        <Text accessibilityRole="header" className="px-item font-ui-bold text-[21px] leading-[26px] text-[#b65c09] dark:text-primary">
          Your essentials all in one place
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-item px-item">
          <EssentialTile kind="shop" title="Shop Kivora" caption="Explore products" color="#e9780b" onPress={() => router.navigate("/categories")} />
          <EssentialTile kind="delivery" title="Delivery options" caption="Door or shop pickup" color="#177b69" onPress={() => openSite("/shipping")} />
          <EssentialTile kind="support" title="Call to order" caption="Speak to us" color="#be4e77" onPress={() => openExternal(telHref(SUPPORT_PHONE))} />
          <EssentialTile kind="food" title="Kivora Food" caption="Order local food" color="#a04b12" onPress={() => openSite("/food")} />
        </ScrollView>
      </View>
    </TabScreen>
  );
}
