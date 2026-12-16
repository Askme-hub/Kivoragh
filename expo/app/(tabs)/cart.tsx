import { router } from "expo-router";

import { EmptyPanel } from "@/components/kivora/EmptyPanel";
import { TabScreen } from "@/components/kivora/TabScreen";

export default function CartScreen() {
  return (
    <TabScreen title="Cart">
      <EmptyPanel
        symbol={{ ios: "cart", android: "shopping_cart" }}
        title="Your cart is empty"
        body="Items you add to your cart will wait for you here."
        action={{ label: "Start shopping", onPress: () => router.navigate("/") }}
      />
    </TabScreen>
  );
}
