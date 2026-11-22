import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../theme";
export function NothingHere() {
  return (
    <View style={styles.empty}>
      <Ionicons
        name="leaf-outline"
        size={46}
        color={colors.muted}
        accessible={false}
      />
      <Text style={styles.text}>Nothing here yet.</Text>
    </View>
  );
}
const styles = StyleSheet.create({
  empty: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 36,
    gap: 12,
  },
  text: {
    color: colors.muted,
    fontSize: 16,
    lineHeight: 22,
    textAlign: "center",
  },
});
