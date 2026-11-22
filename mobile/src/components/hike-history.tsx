import { NothingHere } from "./nothing-here";
import type { ClubEvent } from "../domain/club";
import { Page, Section } from "./ui";
import { EventCard } from "./event-card";

export interface AttendedHike {
  event: ClubEvent;
  distanceKm: number | null;
  checkedInAt?: number;
}
export function HikeHistory({
  hikes = null,
  refreshing = false,
  onRefresh,
}: {
  hikes?: AttendedHike[] | null;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  // Only attendance-backed records, ordered newest first. Never the public archive.
  const visible = [...(hikes ?? [])].sort((a, b) =>
    b.event.start.localeCompare(a.event.start),
  );
  return (
    <Page detail refreshing={refreshing} onRefresh={onRefresh}>
      <Section>
        {!visible.length && <NothingHere />}
        {visible.map(({ event, distanceKm }) => (
          <EventCard
            key={event.id}
            event={event}
            showYear
            distance={
              distanceKm === null
                ? ""
                : `${distanceKm.toLocaleString("en-AU", { maximumFractionDigits: 1 })} km`
            }
          />
        ))}
      </Section>
    </Page>
  );
}
