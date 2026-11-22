import { StyleSheet, Text } from "react-native";
import type { ClubEvent } from "../domain/club";
import { colors } from "../theme";

export const registrationLabels = {
  open: "Open registration",
  approval: "Approval required",
} as const;

export function RegistrationLabel({
  mode,
}: {
  mode: ClubEvent["registrationMode"];
}) {
  return (
    <Text style={[styles.label, mode === "approval" && styles.approval]}>
      {registrationLabels[mode]}
    </Text>
  );
}

const styles = StyleSheet.create({
  label: {
    alignSelf: "flex-start",
    color: colors.forest,
    backgroundColor: colors.pale,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: "500",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 7,
  },
  approval: { backgroundColor: colors.sand },
});
