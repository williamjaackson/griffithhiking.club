import { Pressable, StyleSheet, Text, View } from "react-native";
import type { MemberSummary } from "../domain/club";
import type { StoredCheckIn } from "../domain/checkin";
import { MemberAvatar } from "./member-avatar";
import { MemberProfileLink } from "./member-profile-link";
import { Icon } from "./ui";
import { colors } from "../theme";
export function attendanceTime(at: number) {
  return new Date(at * 1000).toLocaleString("en-AU", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
export function AttendanceMember({
  member,
  checkin,
  checkout,
  onManage,
  disabled,
}: {
  member: MemberSummary;
  checkin?: StoredCheckIn;
  checkout?: StoredCheckIn;
  onManage: () => void;
  disabled: boolean;
}) {
  return (
    <View style={styles.row}>
      <MemberProfileLink member={member} style={styles.identity}>
        <MemberAvatar member={member} size={42} />
        <View style={styles.copy}>
          <Text style={styles.name}>{member.name}</Text>
          <Text style={styles.times}>
            {[
              checkin && `In ${attendanceTime(checkin.receipt.at)}`,
              checkout && `Out ${attendanceTime(checkout.receipt.at)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
      </MemberProfileLink>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Manage ${member.name}’s attendance`}
        disabled={disabled}
        onPress={onManage}
        style={({ pressed }) => [
          styles.manage,
          (pressed || disabled) && { opacity: 0.5 },
        ]}
      >
        <Icon name="ellipsis-horizontal" size={23} color={colors.forest} />
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
  },
  identity: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  copy: { flex: 1, gap: 4 },
  name: { fontSize: 16, color: colors.ink },
  times: { fontSize: 12, lineHeight: 18, color: colors.muted },
  manage: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
});
