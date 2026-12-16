import "react-native-url-polyfill/auto";
import { AuthClient, processLock } from "@supabase/auth-js";
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import { BACKEND_PUBLIC_KEY, BACKEND_URL } from "@/lib/config";
import { createChunkStorage } from "./chunk-storage";

// The same public project as the web app. Never use a service-role key here.
// Loaded only when the installed app contains encrypted storage: a top-level import would
// close an older app shell at launch. Without it the session lives in memory only, never in plain storage.
type SecureStoreModule = typeof import("expo-secure-store");
const SecureStore: SecureStoreModule | null =
  Platform.OS !== "web" && requireOptionalNativeModule("ExpoSecureStore")
    ? (require("expo-secure-store") as SecureStoreModule)
    : null;
const storage = SecureStore
  ? (() => {
      const store = SecureStore;
      const keychain = { keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
      return createChunkStorage({
        getItem: (key) => store.getItemAsync(key, keychain),
        setItem: (key, value) => store.setItemAsync(key, value, keychain),
        removeItem: (key) => store.deleteItemAsync(key, keychain),
      });
    })()
  : undefined;

export const authClient = new AuthClient({
  url: BACKEND_URL + "/auth/v1",
  headers: { apikey: BACKEND_PUBLIC_KEY, Authorization: `Bearer ${BACKEND_PUBLIC_KEY}` },
  storageKey: "kivora.native.auth.v1",
  ...(storage ? { storage } : {}),
  // Quick view is intentionally session-memory only; do not retain real account tokens in its iframe.
  persistSession: Boolean(storage),
  autoRefreshToken: true,
  detectSessionInUrl: false,
  lock: processLock,
});
