import { NativeTabs } from "expo-router/native-tabs";

import { usePlatformTabsOptions } from "@/components/native";
import { useShopping } from "@/lib/shopping/provider";
import { tabs } from "@/lib/tabs";
import { useThemeColors } from "@/lib/theme";

export default function TabsLayout() {
  const options = usePlatformTabsOptions();
  const colors = useThemeColors();
  const { count } = useShopping();
  return (
    <NativeTabs {...options} backgroundColor={colors.card} tintColor={colors.primary} indicatorColor={colors.primarySoft} iconColor={{ default: colors.mutedForeground, selected: colors.primary }} labelStyle={{ default: { color: colors.mutedForeground }, selected: { color: colors.primary } }} badgeBackgroundColor={colors.primary} badgeTextColor={colors.primaryForeground} labelVisibilityMode="labeled">
      {tabs.map((tab) => (
        <NativeTabs.Trigger key={tab.name} name={tab.name}>
          <NativeTabs.Trigger.Icon sf={tab.sf} md={tab.md} />
          <NativeTabs.Trigger.Label>{tab.title}</NativeTabs.Trigger.Label>
          {tab.name === "cart" && count > 0 ? <NativeTabs.Trigger.Badge>{count > 99 ? "99+" : String(count)}</NativeTabs.Trigger.Badge> : null}
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}

