import { canEditEvents } from "../../domain/member-role";
import { useLocalSearchParams } from "expo-router";
import { HikeEditor } from "../../components/hike-editor";
import {
  Button,
  EmptyState,
  LoadingScreen,
  Page,
  Section,
} from "../../components/ui";
import { useClub } from "../../data/club-provider";
import { useEvents } from "../../data/events";

export default function EditHike() {
  const { member } = useClub();
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!canEditEvents(member)) return null;
  if (!id)
    return (
      <Page detail>
        <EmptyState title="Event unavailable" />
      </Page>
    );
  return <LoadedHike id={id} />;
}

function LoadedHike({ id }: { id: string }) {
  // Fetch the management view, including the private meeting details, before editing.
  const { events, loading, error, refresh } = useEvents(true, id);
  if (loading) return <LoadingScreen />;
  const event = events[0];
  if (error || !event)
    return (
      <Page detail>
        <EmptyState title="Event unavailable" message={error || undefined} />
        <Section>
          <Button onPress={() => void refresh()}>Try again</Button>
        </Section>
      </Page>
    );
  if (event.cancelledAt)
    return (
      <Page detail>
        <EmptyState title="Event cancelled" />
      </Page>
    );
  return <HikeEditor key={event.id} event={event} />;
}
