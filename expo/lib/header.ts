import type { NativeStackNavigationOptions } from "expo-router/native-stack";
import { Platform } from "react-native";

import { useThemeColors } from "./theme";

/** The system bar of a pushed screen: the phone's own back control, the screen's name in Kivora's face. */
export function useScreenHeader(title: string): NativeStackNavigationOptions {
  const colors = useThemeColors();
  return {
    headerShown: true,
    title,
    headerBackButtonDisplayMode: "minimal",
    headerShadowVisible: false,
    headerTintColor: colors.primary,
    headerTitleStyle: { fontFamily: "Ubuntu_700Bold", color: colors.foreground },
    headerStyle: Platform.OS === "ios" ? undefined : { backgroundColor: colors.background },
    contentStyle: { backgroundColor: colors.background },
  };
}
