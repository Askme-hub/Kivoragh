import { router } from "expo-router";

import { EmptyPanel } from "@/components/kivora/EmptyPanel";
import { TabScreen } from "@/components/kivora/TabScreen";

export default function WishlistScreen() {
  return (
    <TabScreen title="Wishlist">
      <EmptyPanel
        symbol={{ ios: "heart", android: "favorite" }}
        title="Nothing saved yet"
        body="Products you save for later will be kept here."
        action={{ label: "Start shopping", onPress: () => router.navigate("/") }}
      />
    </TabScreen>
  );
}
