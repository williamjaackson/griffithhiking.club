import { canEditEvents } from "../../domain/member-role";
import { NothingHere } from "../../components/nothing-here";
import { usePageRefresh } from "../../data/use-page-refresh";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import { useClub } from "../../data/club-provider";
import { Button, Icon, Page, Section } from "../../components/ui";
import { EventCard } from "../../components/event-card";
import { TrailDashboard } from "../../components/trail-dashboard";
import { ErrorText } from "../../components/forms";
import { useHikeHistory } from "../../data/hike-history";
import { useLeaderboard } from "../../data/leaderboard";
import { useEvents } from "../../data/events";
import { upcomingEvents } from "../../domain/club";
import { colors, typography } from "../../theme";

export default function Home() {
  const { member } = useClub();
  const history = useHikeHistory();
  const leaderboard = useLeaderboard();
  const { events, error, loading, refresh } = useEvents();
  const page = usePageRefresh([
    () => refresh(),
    () => history.refresh(),
    () => leaderboard.refresh(),
  ]);
  const upcoming = upcomingEvents(events);
  return (
    <Page
      tabBody
      refreshing={page.refreshing}
      onRefresh={() => void page.refresh()}
    >
      <Section>
        <TrailDashboard
          stats={history.stats}
          position={leaderboard.data?.self}
        />
        <ErrorText message={leaderboard.error} />
      </Section>
      <Section style={styles.eventsSection}>
        <View style={styles.sectionHeading}>
          <Text
            accessibilityRole="header"
            style={[styles.sectionTitle, { flex: 1 }]}
          >
            Upcoming events
          </Text>
          {canEditEvents(member) && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Draft events"
              onPress={() => router.push("/admin/drafts")}
              style={({ pressed }) => [
                styles.draftsLink,
                pressed && { opacity: 0.55 },
              ]}
            >
              <Icon name="documents-outline" size={18} color={colors.olive} />
              <Text style={styles.draftsText}>Drafts</Text>
              <Icon name="chevron-forward" size={16} color={colors.olive} />
            </Pressable>
          )}
        </View>
        {loading && (
          <ActivityIndicator
            color={colors.olive}
            accessibilityLabel="Loading events"
          />
        )}
        <ErrorText message={error} />
        {error && (
          <Button
            secondary
            disabled={loading || page.refreshing}
            onPress={() => void refresh()}
          >
            Try again
          </Button>
        )}
        {!loading &&
          upcoming.map((event) => <EventCard key={event.id} event={event} />)}
        {!loading && !error && !upcoming.length && <NothingHere />}
      </Section>
    </Page>
  );
}

const styles = StyleSheet.create({
  draftsText: { color: colors.olive, fontSize: 14, fontWeight: "600" },
  sectionHeading: { flexDirection: "row", alignItems: "center", gap: 12 },
  draftsLink: {
    flexDirection: "row",
    gap: 6,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  eventsSection: { marginTop: 8 },
  sectionTitle: {
    ...typography.display,
    color: colors.forest,
    fontSize: 26,
    lineHeight: 36,
  },
  empty: {
    backgroundColor: colors.pale,
    borderRadius: 18,
    padding: 24,
    minHeight: 120,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
});
