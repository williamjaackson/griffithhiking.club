import { ActivityIndicator } from "react-native";
import { router, Stack } from "expo-router";
import { useClub } from "../../data/club-provider";
import { useEvents } from "../../data/events";
import { usePageRefresh } from "../../data/use-page-refresh";
import { canEditEvents } from "../../domain/member-role";
import { Page, Section, Button } from "../../components/ui";
import { EventCard } from "../../components/event-card";
import { NothingHere } from "../../components/nothing-here";
import { ErrorText } from "../../components/forms";
import { colors } from "../../theme";
export default function DraftEvents() {
  const { member } = useClub();
  if (!canEditEvents(member)) return null;
  return <DraftList />;
}
function DraftList() {
  const { events, loading, error, refresh } = useEvents(true);
  const page = usePageRefresh([refresh]);
  const drafts = events
    .filter((event) => !event.published)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (
    <Page
      detail
      refreshing={page.refreshing}
      onRefresh={() => void page.refresh()}
    >
      <Stack.Screen options={{ title: "Draft events" }} />
      <Section>
        {loading && (
          <ActivityIndicator
            color={colors.olive}
            accessibilityLabel="Loading drafts"
          />
        )}
        <ErrorText message={error} />
        {error && (
          <Button secondary onPress={() => void refresh()}>
            Try again
          </Button>
        )}
        {!loading && !error && !drafts.length && <NothingHere />}
        {drafts.map((event) => (
          <EventCard
            key={event.id}
            event={event}
            showYear
            onPress={() =>
              router.push({
                pathname: "/admin/edit-hike",
                params: { id: event.id },
              })
            }
          />
        ))}
        <Button secondary onPress={() => router.push("/admin/create-hike")}>
          Create event
        </Button>
      </Section>
    </Page>
  );
}
