import { Popup as Modal } from "./popup";
import { useMemberAttendance } from "../data/use-member-attendance";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { AttendanceMode, SavedPass } from "../domain/checkin";
import { memberCheckOut } from "../data/member-checkout";
import { useDeferredMemberProfile } from "./deferred-member-profile";
import { nearbyCheckIn } from "../data/nearby";
import { useClub } from "../data/club-provider";
import { useAction, ErrorText } from "./forms";
import { Icon } from "./ui";
import { colors, typography } from "../theme";
export function WirelessCheckIn({
  pass,
  errorResetVersion = 0,
}: {
  pass: SavedPass;
  errorResetVersion?: number;
}) {
  const { member } = useClub();
  const action = useAction();
  const profile = useDeferredMemberProfile();
  const active = useMemberAttendance();
  const current = active[0];
  const mode: AttendanceMode = current ? "check-out" : "check-in";
  const iconColor = mode === "check-out" ? colors.danger : colors.olive;
  const label = mode === "check-out" ? "Check-out" : "Check-in";
  // Refresh clears old messages without restarting an in-flight Bluetooth request.
  const [attemptVersion, setAttemptVersion] = useState(errorResetVersion);
  const [confirmation, setConfirmation] = useState<{
    at: number;
    mode: AttendanceMode;
  } | null>(null);
  return (
    <View style={styles.container}>
      <View style={styles.buttonRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: action.busy, busy: action.busy }}
          style={({ pressed }) => [
            styles.checkInButton,
            (pressed || action.busy) && { opacity: 0.6 },
          ]}
          disabled={action.busy}
          onPress={() => {
            setAttemptVersion(errorResetVersion);
            void action.run(async () => {
              if (!member) return;
              const result =
                mode === "check-out" && current
                  ? await memberCheckOut(member.id, pass, current.eventId)
                  : await nearbyCheckIn(member.id, pass);
              setConfirmation({ at: result.receipt.at, mode });
            });
          }}
        >
          {action.busy ? (
            <ActivityIndicator color={iconColor} />
          ) : (
            <Icon
              name={mode === "check-out" ? "exit-outline" : "checkmark-circle"}
              size={23}
              color={iconColor}
            />
          )}
          <Text style={styles.checkInLabel}>
            {action.busy
              ? mode === "check-out"
                ? "Checking out…"
                : "Checking in…"
              : label}
          </Text>
        </Pressable>
      </View>
      <ErrorText
        message={attemptVersion === errorResetVersion ? action.error : null}
      />
      <Modal
        onDismiss={profile.onDismiss}
        visible={Boolean(confirmation)}
        onRequestClose={() => setConfirmation(null)}
      >
        <SafeAreaView style={styles.success}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close confirmation"
            onPress={() => setConfirmation(null)}
            style={styles.close}
          >
            <Icon name="close" size={28} color={colors.paper} />
          </Pressable>
          <View style={styles.content}>
            <Icon name="checkmark-circle" size={112} color={colors.paper} />
            <Text style={styles.heading}>
              {confirmation?.mode === "check-out"
                ? "Checked out"
                : "Checked in"}
            </Text>
            {member && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`View ${member.name}’s profile`}
                onPress={() =>
                  profile.open(member, () => setConfirmation(null))
                }
              >
                <Text style={styles.name}>{member.name}</Text>
              </Pressable>
            )}
            {confirmation && (
              <Text style={styles.time}>
                {new Date(confirmation.at * 1000).toLocaleString("en-AU", {
                  day: "numeric",
                  month: "short",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </Text>
            )}
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setConfirmation(null)}
            style={styles.done}
          >
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        </SafeAreaView>
      </Modal>
    </View>
  );
}
const styles = StyleSheet.create({
  buttonRow: {
    flexDirection: "row",
    backgroundColor: "#fff",
    borderRadius: 14,
    overflow: "hidden",
  },
  checkInButton: {
    flex: 1,
    backgroundColor: "#fff",
    minHeight: 54,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 14,
  },
  checkInLabel: { color: colors.forest, fontSize: 16, fontWeight: "600" },
  container: { width: "100%", maxWidth: 380, alignSelf: "center", gap: 12 },
  success: { flex: 1, backgroundColor: colors.forest, padding: 24 },
  close: {
    alignSelf: "flex-end",
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  content: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16 },
  heading: {
    ...typography.display,
    fontSize: 48,
    lineHeight: 58,
    color: colors.paper,
  },
  name: {
    fontSize: 24,
    color: colors.paper,
    fontWeight: "600",
    textAlign: "center",
  },
  time: { fontSize: 15, color: colors.paper, opacity: 0.8 },
  done: {
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: colors.paper,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  doneText: { color: colors.forest, fontSize: 16, fontWeight: "600" },
});
