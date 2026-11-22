import "react-native-url-polyfill/auto";
import { createClient, processLock } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { chunkedStorage, type KeyStore } from "../domain/session-storage";
import type { Database } from "./database.types";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const configured = Boolean(url && key);
const nativeStorage = chunkedStorage({
  getItem: SecureStore.getItemAsync,
  setItem: (key, value) =>
    SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    }),
  removeItem: SecureStore.deleteItemAsync,
});
const webStorage: KeyStore = {
  getItem: async (key) =>
    typeof localStorage === "undefined" ? null : localStorage.getItem(key),
  setItem: async (key, value) => {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  },
  removeItem: async (key) => {
    if (typeof localStorage !== "undefined") localStorage.removeItem(key);
  },
};
export const supabase = configured
  ? createClient<Database>(url!, key!, {
      auth: {
        storage: Platform.OS === "web" ? webStorage : nativeStorage,
        flowType: "pkce",
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        lock: processLock,
      },
    })
  : null;
export function database() {
  if (!supabase)
    throw new Error("The app's account service has not been configured.");
  return supabase;
}
