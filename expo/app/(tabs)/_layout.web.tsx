import { Tabs } from "expo-router/js-tabs";
import { SymbolView } from "expo-symbols";

import { FloatingTabBar } from "@/components/floating-tab-bar";
import { useShopping } from "@/lib/shopping/provider";
import { tabs } from "@/lib/tabs";
import { useThemeColors } from "@/lib/theme";

// Quick view's bottom bar; the phones use the native tab bar in _layout.tsx. Both map over lib/tabs.ts.
export default function TabsLayout() {
  const colors = useThemeColors();
  const { count } = useShopping();
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary }} tabBar={(props) => <FloatingTabBar {...props} />}>
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarBadge: tab.name === "cart" && count > 0 ? (count > 99 ? "99+" : count) : undefined,
            tabBarIcon: ({ color, size }) => <SymbolView name={{ web: tab.web }} tintColor={color} size={size} />,
          }}
        />
      ))}
    </Tabs>
  );
}
