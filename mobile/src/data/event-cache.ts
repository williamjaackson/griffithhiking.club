import type { ClubEvent } from "../domain/club";
import { localStore } from "./local-store";

// Cached navigation does not grant access to private meeting details.
export function offlineEvent(event: ClubEvent): ClubEvent {
  return { ...event, detailsUnlocked: false, meetingPoint: "", timeLabel: "" };
}
export async function cachedEvents(
  owner: string,
  id?: string,
): Promise<ClubEvent[]> {
  if (id) {
    const detail = await localStore.get(`${owner}/events/${id}`);
    if (detail) return [offlineEvent(JSON.parse(detail))];
  }
  const raw = await localStore.get(`${owner}/events/all`);
  const events: ClubEvent[] = raw ? JSON.parse(raw) : [];
  return events.filter((event) => !id || event.id === id).map(offlineEvent);
}
export async function cacheEvents(
  owner: string,
  events: ClubEvent[],
  id?: string,
) {
  const publicEvents = events.map(offlineEvent);
  if (id) {
    if (publicEvents[0])
      await localStore.set(
        `${owner}/events/${id}`,
        JSON.stringify(publicEvents[0]),
      );
    else {
      await localStore.remove(`${owner}/events/${id}`);
      const all = await cachedEvents(owner);
      await localStore.set(
        `${owner}/events/all`,
        JSON.stringify(all.filter((event) => event.id !== id)),
      );
    }
  } else {
    const ids = new Set(publicEvents.map((event) => event.id));
    for (const row of await localStore.list(`${owner}/events/`)) {
      if (!ids.has(row.key.slice(`${owner}/events/`.length)))
        await localStore.remove(row.key);
    }
    await localStore.set(`${owner}/events/all`, JSON.stringify(publicEvents));
    for (const event of publicEvents)
      await localStore.set(
        `${owner}/events/${event.id}`,
        JSON.stringify(event),
      );
  }
}
