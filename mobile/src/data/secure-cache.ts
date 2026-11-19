import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { chunkedStorage } from "../domain/session-storage";
export const secureCache = chunkedStorage(
  Platform.OS === "web"
    ? {
        getItem: async (key) =>
          typeof localStorage === "undefined"
            ? null
            : localStorage.getItem(key),
        setItem: async (key, value) => localStorage.setItem(key, value),
        removeItem: async (key) => localStorage.removeItem(key),
      }
    : {
        getItem: SecureStore.getItemAsync,
        setItem: (key, value) =>
          SecureStore.setItemAsync(key, value, {
            keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
          }),
        removeItem: SecureStore.deleteItemAsync,
      },
);
