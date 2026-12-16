import { DarkTheme, DefaultTheme, type Theme } from "expo-router";
import { colorScheme, useColorScheme } from "nativewind";
import { type ColorValue, DynamicColorIOS, Platform, StyleSheet } from "react-native";

export { innerRadius, radius } from "./radius";

// Spacing steps in pt; the same names as the Tailwind spacing tokens.
export const space = { inline: 4, stack: 8, item: 12, inset: 16, margin: 20, group: 32, pause: 48, hero: 96 } as const;

// One device pixel: the width of every separator line (`border-hairline`, `h-hairline` in classes).
export const hairline = StyleSheet.hairlineWidth;

// Kivora: the website's warm cream ground, Kivora orange and Ubuntu, moving with a quick settle.
// Hex mirror of the RGB channels in global.css — change a token in both places.
export const palette = {
  light: {
    background: "#fbf5ec",
    foreground: "#16100e",
    card: "#ffffff",
    cardForeground: "#16100e",
    primary: "#ff6d00",
    primaryForeground: "#ffffff",
    primarySoft: "#ffe8d6",
    secondary: "#eeeae7",
    secondaryForeground: "#16100e",
    muted: "#f3f1f1",
    mutedForeground: "#69615f",
    destructive: "#e62c2c",
    destructiveForeground: "#ffffff",
    border: "#e0dddc",
    input: "#e6e4e3",
    flash: "#d40530",
    teal: "#8dd2da",
    tealForeground: "#002635",
    band: "#201916",
    success: "#2e9e52",
  },
  dark: {
    background: "#0d0806",
    foreground: "#f9f8f7",
    card: "#16100e",
    cardForeground: "#f9f8f7",
    primary: "#ff6d00",
    primaryForeground: "#0d0806",
    primarySoft: "#492107",
    secondary: "#26201e",
    secondaryForeground: "#f9f8f7",
    muted: "#1f1917",
    mutedForeground: "#aaa3a0",
    destructive: "#f9423d",
    destructiveForeground: "#ffffff",
    border: "#2a2523",
    input: "#2f2a28",
    flash: "#df1e39",
    teal: "#8dd2da",
    tealForeground: "#002635",
    band: "#1b1412",
    success: "#3bb360",
  },
} as const;

export type ColorScheme = keyof typeof palette;
export type ThemeColors = (typeof palette)[ColorScheme];

// NativeWind's store is what `dark:` utilities read, so hook colors and utilities cannot disagree.
export function useAppColorScheme(): ColorScheme {
  return useColorScheme().colorScheme === "dark" ? "dark" : "light";
}

export function useThemeColors(): ThemeColors {
  return palette[useAppColorScheme()];
}

/**
 * A color with a light and a dark value, for style props on every platform (`DynamicColorIOS` throws on Android).
 *
 * iOS swaps it natively when the appearance changes. Android and web return the value for the scheme at the time
 * of the call, so call it while rendering a component that re-renders on a scheme change (one using `useThemeColors`).
 */
export function dynamicColor(light: string, dark: string): ColorValue {
  if (Platform.OS === "ios") return DynamicColorIOS({ light, dark });
  return colorScheme.get() === "dark" ? dark : light;
}

function navigationTheme(scheme: ColorScheme, base: Theme): Theme {
  const colors = palette[scheme];
  return {
    ...base,
    colors: {
      primary: colors.primary,
      background: colors.background,
      card: colors.card,
      text: colors.foreground,
      border: colors.border,
      notification: colors.destructive,
    },
  };
}

export const navigationThemes: Record<ColorScheme, Theme> = {
  light: navigationTheme("light", DefaultTheme),
  dark: navigationTheme("dark", DarkTheme),
};
