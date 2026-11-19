import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import type { EventRoster } from "../domain/event-registrations";
import { Icon } from "./ui";
import { colors } from "../theme";
export function EventRegistrationCounts({
  eventId,
  approval,
  data,
}: {
  eventId: string;
  approval: boolean;
  data: EventRoster | null;
}) {
  return (
    <View style={styles.row}>
      {(
        ["confirmed", ...(approval ? (["pending"] as const) : [])] as const
      ).map((group, index) => {
        const label =
          group === "confirmed" ? "Registered" : "Awaiting approval";
        return (
          <Pressable
            key={group}
            accessibilityRole="button"
            accessibilityLabel={`${data?.counts[group] ?? "Loading"} ${label.toLowerCase()}`}
            onPress={() =>
              router.push({
                pathname: "/registrations/[id]",
                params: { id: eventId, group },
              })
            }
            style={({ pressed }) => [
              styles.count,
              index > 0 && styles.divider,
              pressed && { opacity: 0.6 },
            ]}
          >
            <Icon
              name={group === "confirmed" ? "people-outline" : "time-outline"}
              size={22}
              color={colors.olive}
            />
            <View style={styles.copy}>
              <Text style={styles.number}>{data?.counts[group] ?? "—"}</Text>
              <Text style={styles.label}>{label}</Text>
            </View>
            <Icon name="chevron-forward" size={15} color={colors.muted} />
          </Pressable>
        );
      })}
    </View>
  );
}
const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    backgroundColor: colors.pale,
    borderRadius: 14,
    paddingVertical: 12,
  },
  count: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    minHeight: 44,
    paddingHorizontal: 14,
  },
  divider: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: colors.border,
  },
  copy: { flex: 1, gap: 2 },
  number: {
    color: colors.forest,
    fontWeight: "600",
    fontSize: 19,
    fontVariant: ["tabular-nums"],
  },
  label: { color: colors.forest, fontSize: 12, lineHeight: 16 },
});
