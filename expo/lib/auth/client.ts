import "react-native-url-polyfill/auto";
import { AuthClient, processLock } from "@supabase/auth-js";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { BACKEND_PUBLIC_KEY, BACKEND_URL } from "@/lib/config";
import { createChunkStorage } from "./chunk-storage";

// The same public project as the web app. Never use a service-role key here.
const native = Platform.OS !== "web";
const keychain = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const storage = native ? createChunkStorage({
  getItem: (key) => SecureStore.getItemAsync(key, keychain),
  setItem: (key, value) => SecureStore.setItemAsync(key, value, keychain),
  removeItem: (key) => SecureStore.deleteItemAsync(key, keychain),
}) : undefined;

export const authClient = new AuthClient({
  url: BACKEND_URL + "/auth/v1",
  headers: { apikey: BACKEND_PUBLIC_KEY, Authorization: `Bearer ${BACKEND_PUBLIC_KEY}` },
  storageKey: "kivora.native.auth.v1",
  ...(storage ? { storage } : {}),
  // Quick view is intentionally session-memory only; do not retain real account tokens in its iframe.
  persistSession: native,
  autoRefreshToken: true,
  detectSessionInUrl: false,
  lock: processLock,
});
