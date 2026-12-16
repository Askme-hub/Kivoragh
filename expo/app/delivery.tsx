import { Stack } from "expo-router";
import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/Text";
import { useScreenHeader } from "@/lib/header";
import { readable } from "@/lib/layout";
import { space, useThemeColors } from "@/lib/theme";

function Option({ symbol, title, body, separated }: { symbol: { ios: SFSymbol; android: AndroidSymbol }; title: string; body: string; separated?: boolean }) {
  const colors = useThemeColors();
  return (
    <View>
      {separated ? <View className="ml-[52px] h-hairline bg-border" /> : null}
      <View className="flex-row gap-item p-inset">
        <SymbolView name={{ ios: symbol.ios, android: symbol.android, web: symbol.android }} size={24} tintColor={colors.primary} />
        <View className="flex-1 gap-inline">
          <Text className="font-ui-bold text-[17px] leading-[22px]">{title}</Text>
          <Text className="text-[15px] leading-[21px] text-muted-foreground">{body}</Text>
        </View>
      </View>
    </View>
  );
}

/** The two ways an order reaches a customer. */
export default function DeliveryScreen() {
  const insets = useSafeAreaInsets();
  const screenHeader = useScreenHeader("Delivery options");
  return (
    <>
      <Stack.Screen options={screenHeader} />
      <ScrollView className="flex-1 bg-background" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[readable, { padding: space.item, paddingBottom: insets.bottom + space.group }]}>
        <View className="overflow-hidden rounded-card bg-card">
          <Option
            symbol={{ ios: "shippingbox", android: "local_shipping" }}
            title="Door delivery"
            body="Your order is brought to your address. The fee and delivery time depend on your region and the seller, and are confirmed at checkout before you pay."
          />
          <Option
            separated
            symbol={{ ios: "storefront", android: "storefront" }}
            title="Seller shop pickup"
            body="Where a seller offers it, you can collect your order from the seller's own shop instead."
          />
        </View>
      </ScrollView>
    </>
  );
}
