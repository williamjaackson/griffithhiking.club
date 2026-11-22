import { Platform, Pressable, StyleSheet } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { colors } from "../theme";

function CloseSheetButton() {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Close"
      onPress={() => {
        if (router.canGoBack()) router.back();
        else router.replace("/");
      }}
      style={({ pressed }) => [styles.close, pressed && { opacity: 0.55 }]}
    >
      <Ionicons name="close" size={24} color={colors.olive} />
    </Pressable>
  );
}

export const sheetOptions = {
  presentation: "modal" as const,
  headerRight: Platform.OS === "ios" ? CloseSheetButton : undefined,
  headerBackVisible: Platform.OS === "ios" ? false : undefined,
};

const styles = StyleSheet.create({
  close: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
});
