import { MemberProfileLink } from "../components/member-profile-link";
import { NothingHere } from "../components/nothing-here";
import { usePageRefresh } from "../data/use-page-refresh";
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLeaderboard } from "../data/leaderboard";
import { useClub } from "../data/club-provider";
import { MemberAvatar } from "../components/member-avatar";
import { Button } from "../components/ui";
import { ErrorText } from "../components/forms";
import type { LeaderboardEntry } from "../domain/leaderboard";
import { colors, fonts } from "../theme";

function Leader({
  entry,
  you,
  first = false,
  last = false,
}: {
  entry: LeaderboardEntry;
  you: boolean;
  first?: boolean;
  last?: boolean;
}) {
  return (
    <MemberProfileLink
      member={entry}
      style={[
        styles.row,
        you && styles.you,
        first && styles.first,
        last && styles.last,
      ]}
    >
      <Text style={styles.rank}>#{entry.rank}</Text>
      <MemberAvatar member={entry} size={42} />
      <View style={styles.identity}>
        <Text style={styles.name}>{entry.name}</Text>
        {you && <Text style={styles.youLabel}>You</Text>}
      </View>
      <View style={styles.total}>
        <Text style={styles.count}>{entry.hikes}</Text>
        <Text style={styles.unit}>
          {entry.hikes === 1 ? "event" : "events"}
        </Text>
      </View>
    </MemberProfileLink>
  );
}
export default function LeaderboardScreen() {
  const board = useLeaderboard();
  const owner = useClub().member?.id;
  const page = usePageRefresh([() => board.refresh()]);
  return (
    <SafeAreaView edges={["left", "right", "bottom"]} style={styles.page}>
      <FlatList
        data={board.data?.leaders.slice(0, 10) ?? []}
        keyExtractor={(entry) => entry.id}
        refreshing={page.refreshing}
        onRefresh={() => void page.refresh()}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          board.error ? (
            <View style={styles.error}>
              <ErrorText message={board.error} />
              <Button secondary onPress={() => void page.refresh()}>
                Try again
              </Button>
            </View>
          ) : undefined
        }
        renderItem={({ item, index }) => (
          <Leader
            entry={item}
            you={item.id === owner}
            first={index === 0}
            last={index === Math.min(board.data?.leaders.length ?? 0, 10) - 1}
          />
        )}
        ListEmptyComponent={
          !board.data && !board.error ? (
            <ActivityIndicator
              color={colors.olive}
              accessibilityLabel="Loading leaderboard"
            />
          ) : board.data ? (
            <NothingHere />
          ) : undefined
        }
      />
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: {
    padding: 24,
    paddingTop: 18,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
    paddingBottom: 40,
  },
  error: { gap: 10, marginBottom: 20 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 15,
    paddingVertical: 18,
    minHeight: 83,
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  first: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 0,
  },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  you: { backgroundColor: colors.pale },
  rank: {
    width: 36,
    fontFamily: fonts.editorial,
    fontSize: 23,
    color: colors.forest,
    fontVariant: ["tabular-nums"],
  },
  identity: { flex: 1, gap: 4 },
  name: { fontSize: 15, fontWeight: "500", color: colors.ink, lineHeight: 21 },
  youLabel: { fontSize: 11, color: colors.olive, fontWeight: "600" },
  total: { minWidth: 30, alignItems: "flex-end", gap: 2 },
  count: {
    fontFamily: fonts.editorial,
    fontSize: 25,
    color: colors.forest,
    fontVariant: ["tabular-nums"],
  },
  unit: { fontSize: 10, color: colors.muted },
  empty: {
    color: colors.muted,
    fontSize: 15,
    textAlign: "center",
    paddingVertical: 30,
  },
});
