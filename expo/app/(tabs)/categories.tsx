import { EmptyPanel } from "@/components/kivora/EmptyPanel";
import { TabScreen } from "@/components/kivora/TabScreen";
import { openSite } from "@/lib/links";

export default function CategoriesScreen() {
  return (
    <TabScreen title="Categories">
      <EmptyPanel
        symbol={{ ios: "square.grid.2x2", android: "grid_view" }}
        title="Categories are on the way"
        body="Kivora's shop categories will show here. For now you can browse them on the website."
        action={{ label: "Browse on kivoragh.shop", onPress: () => openSite("/categories") }}
      />
    </TabScreen>
  );
}
