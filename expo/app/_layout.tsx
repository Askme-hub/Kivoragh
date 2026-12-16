// Gesture handler must load before navigation modules (Expo Router requirement).
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "../global.css";
import { Ubuntu_400Regular, Ubuntu_500Medium, Ubuntu_700Bold, useFonts } from "@expo-google-fonts/ubuntu";
import Constants from "expo-constants";
import { Stack, ThemeProvider } from "expo-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { StatusBar } from "expo-status-bar";
import { colorScheme } from "nativewind";
import { useEffect, useLayoutEffect, useState } from "react";
import { ActivityIndicator, Platform, Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { LovablePreviewErrorReporter } from "../components/lovable-preview-error-reporter";
import { isEmbeddedWeb, LovablePreviewSafeArea } from "../components/lovable-preview-safe-area";
import { LovablePreviewTextSelection } from "../components/lovable-preview-text-selection";
import { LovableSimulatorGuard } from "../components/lovable-simulator-guard";
import { platformStackOptions } from "../components/native/stackOptions";
import { OSBridge } from "../components/os/OSBridge";
import { ExpandHost } from "../components/ui/ExpandCard";
import { queryClient } from "../lib/catalog/hooks";
import { ReduceMotionSync, useEntranceReady } from "../lib/motion";
import { navigationThemes, useAppColorScheme } from "../lib/theme";
import { AuthProvider } from "../lib/auth/provider";
import { initializeAppearance } from "../lib/settings/appearance";
import { ShoppingProvider } from "../lib/shopping/provider";
import { ToastHost } from "../components/ui/Toast";

// Only Quick view has a document; the phone's type check has no DOM types.
declare const document: {
  documentElement: { classList: { toggle(token: string, force?: boolean): void } };
};

const userInterfaceStyle = Constants.expoConfig?.userInterfaceStyle ?? "light";

// A screen opened directly by a reload gets the home screen under it, so back works.
// Resolved from existing routes: an anchor naming a missing route throws on launch.
const homeRoutes =
  __DEV__ && isEmbeddedWeb
    ? require.context("./", true, /^\.\/(?:(?:\([^/]+\)\/)?index|\([^/]+\)\/_layout)\.[jt]sx?$/)
    : null;

/** Returns the route name of the app's home screen, or undefined when there is no single one. */
function findHomeRoute(routeFiles: string[]): string | undefined {
  const groups = routeFiles
    .filter((file) => /\/index\.[jt]sx?$/.test(file))
    .map((file) => /^\.\/(\([^/]+\))\//.exec(file)?.[1]);
  if (groups.includes(undefined)) return "index";
  if (groups.length !== 1) return undefined;
  // A group without its own _layout names its home route "(group)/index".
  const group = groups[0];
  // Expo Router splits an array group such as "(home,search)" into routes named per member.
  if (group?.includes(",")) return undefined;
  return routeFiles.some((file) => file.startsWith(`./${group}/_layout.`)) ? group : `${group}/index`;
}

export const unstable_settings = {
  get anchor() {
    return homeRoutes ? findHomeRoute(homeRoutes.keys()) : undefined;
  },
};

export default function RootLayout() {
  const scheme = useAppColorScheme();
  const entranceReady = useEntranceReady();
  const [fontsLoaded, fontError] = useFonts({ Ubuntu_400Regular, Ubuntu_500Medium, Ubuntu_700Bold });
  const [startupDeadline, setStartupDeadline] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setStartupDeadline(true), 5000);
    return () => clearTimeout(timer);
  }, []);

  useLayoutEffect(() => {
    // Native applies app.json's userInterfaceStyle itself; on web nothing reads it, so seed NativeWind's store.
    if (Platform.OS === "web") colorScheme.set(userInterfaceStyle === "automatic" ? "system" : userInterfaceStyle);
    void initializeAppearance();
  }, []);

  useLayoutEffect(() => {
    // NativeWind's web store follows the OS while unpinned but only toggles <html>'s `dark` class from set().
    if (Platform.OS !== "web") return;
    document.documentElement.classList.toggle("dark", scheme === "dark");
  }, [scheme]);

  // The entrance preference is not essential. Quick view can also use a system font if
  // the editor cannot load Ubuntu. Never leave the app's root blank indefinitely.
  const waitingForEntrance = !entranceReady && !startupDeadline;
  const waitingForFont = !fontsLoaded && !fontError && !startupDeadline;
  if (waitingForEntrance || waitingForFont) {
    return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: scheme === "dark" ? "#0d0806" : "#fff" }}>
      <ActivityIndicator color="#ff6d00" />
      <Text style={{ marginTop: 12, color: scheme === "dark" ? "#fff" : "#16100e" }}>Starting Kivora…</Text>
    </View>;
  }
  if (!fontsLoaded && Platform.OS !== "web") {
    // Native custom fonts require registration. Surface a useful status until loading completes,
    // rather than attempting to render a missing native font or a blank screen.
    return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: scheme === "dark" ? "#0d0806" : "#fff" }}>
      <Text style={{ color: scheme === "dark" ? "#fff" : "#16100e", textAlign: "center" }}>
        {fontError ? "Kivora could not load its fonts. Close and reopen the app to try again." : "Kivora is still loading its fonts. Please reopen the app if this continues."}
      </Text>
    </View>;
  }

  return (
    // Native gesture components need this root, and Expo Router does not provide it.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <LovablePreviewErrorReporter>
          <LovablePreviewSafeArea>
            <LovableSimulatorGuard>
              <QueryClientProvider client={queryClient}>
              <ThemeProvider value={navigationThemes[scheme]}>
                <LovablePreviewTextSelection />
                <ReduceMotionSync />
                <OSBridge />
                <StatusBar style="auto" />
                <AuthProvider>
                  <ShoppingProvider>
                    <ExpandHost>
                      <Stack
                        screenOptions={{
                          headerShown: false,
                          ...platformStackOptions,
                        }}
                      />
                    </ExpandHost>
                    <ToastHost />
                  </ShoppingProvider>
                </AuthProvider>
              </ThemeProvider>
              </QueryClientProvider>
            </LovableSimulatorGuard>
          </LovablePreviewSafeArea>
        </LovablePreviewErrorReporter>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}


