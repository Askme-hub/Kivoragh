import type { ReactNode } from "react";
import { Platform, ScrollView, type ScrollViewProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTabBarClearance } from "@/components/floating-tab-bar";
import { Text } from "@/components/ui/Text";
import { readable } from "@/lib/layout";
import { space } from "@/lib/theme";

/** The top and bottom padding a tab's scrolling content needs: the status bar where the tab bar does not give it, and the tab bar's own height. */
export function useTabInsets(): { top: number; bottom: number } {
  const insets = useSafeAreaInsets();
  const clearance = useTabBarClearance();
  return { top: (Platform.OS === "ios" ? 0 : insets.top) + space.item, bottom: clearance };
}

/** The scrolling ground of every tab: safe areas, tab bar clearance and the screen's title in one place. */
export function TabScreen({ title, children, refreshControl }: { title?: string; children: ReactNode; refreshControl?: ScrollViewProps["refreshControl"] }) {
  const insets = useSafeAreaInsets();
  const clearance = useTabBarClearance();
  // The iPhone tab bar insets the scroll view itself; Android and Quick view take the status bar from here.
  const top = Platform.OS === "ios" ? 0 : insets.top;
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={refreshControl}
      contentContainerStyle={[readable, { flexGrow: 1, paddingTop: top + space.item, paddingBottom: clearance + space.group }]}
    >
      {title ? (
        <Text accessibilityRole="header" className="px-inset pb-item font-ui-bold text-[28px] leading-[34px]">
          {title}
        </Text>
      ) : null}
      {children}
    </ScrollView>
  );
}
