import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { colors, fonts } from "../theme";
import { Icon } from "./ui";
import {
  leaderboardPosition,
  type LeaderboardEntry,
} from "../domain/leaderboard";

export interface TrailStats {
  hikes: number;
  distanceKm: number;
  longestHikeKm: number;
}

export function TrailDashboard({
  stats = null,
  position,
  readOnly = false,
  positionLabel,
}: {
  stats?: TrailStats | null;
  position?: LeaderboardEntry | null;
  readOnly?: boolean;
  positionLabel?: string;
}) {
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole={readOnly ? undefined : "button"}
        disabled={readOnly}
        accessibilityLabel={readOnly ? undefined : "View your events"}
        onPress={() => router.push("/hikes")}
        style={({ pressed }) => [styles.totals, pressed && { opacity: 0.6 }]}
      >
        {[
          [stats?.hikes.toLocaleString("en-AU") ?? "—", "Events"],
          [
            stats?.distanceKm.toLocaleString("en-AU", {
              maximumFractionDigits: 1,
            }) ?? "—",
            "km walked",
          ],
          [
            stats?.longestHikeKm.toLocaleString("en-AU", {
              maximumFractionDigits: 1,
            }) ?? "—",
            "Longest walk",
          ],
        ].map(([value, label], i) => (
          <View key={label} style={[styles.total, i > 0 && styles.divider]}>
            <Text
              style={styles.value}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              {value}
              {i === 2 && <Text style={styles.unit}> km</Text>}
            </Text>
            <Text style={styles.label}>{label}</Text>
          </View>
        ))}
      </Pressable>
      <Pressable
        accessibilityRole={readOnly ? undefined : "button"}
        disabled={readOnly}
        onPress={() => router.push("/leaderboard")}
        style={({ pressed }) => [
          styles.leaderboard,
          pressed && { opacity: 0.65 },
        ]}
      >
        <Icon name="trophy-outline" size={19} color={colors.forest} />
        <Text style={styles.position}>
          {positionLabel ?? leaderboardPosition(position)}
        </Text>
        {!readOnly && (
          <Icon name="chevron-forward" size={17} color={colors.forest} />
        )}
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  card: { borderRadius: 22, overflow: "hidden", backgroundColor: colors.olive },
  leaderboard: {
    backgroundColor: colors.pale,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 15,
    minHeight: 50,
  },
  position: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "500",
    color: colors.forest,
  },
  totals: {
    paddingVertical: 22,
    flexDirection: "row",
  },
  total: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    minHeight: 54,
  },
  divider: { borderLeftWidth: 1, borderLeftColor: "rgba(242,237,223,0.25)" },
  value: {
    fontFamily: fonts.editorial,
    color: colors.card,
    fontSize: 26,
    lineHeight: 32,
    fontVariant: ["tabular-nums"],
  },
  unit: { fontSize: 10 },
  label: {
    color: colors.paper,
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
  },
});
