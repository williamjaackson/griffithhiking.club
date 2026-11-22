import { registerPush } from "./push-notifications";
import { toOrganiser } from "./organisers";
import { meetingPointUrl } from "../domain/meeting-point";
import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { database } from "./supabase";
import { useClub } from "./club-provider";
import { cachedEvents, cacheEvents, offlineEvent } from "./event-cache";
import { ensureHikePrepared } from "./checkin-store";
import { canCheckIn } from "../domain/checkin";
import type { Database } from "./database.types";
import {
  upcomingEvents,
  httpsUrl,
  isRealDate,
  type ClubEvent,
  type EventInput,
} from "../domain/club";
type EventRow =
  Database["public"]["Functions"]["app_events"]["Returns"][number];
export function toEvent(row: EventRow): ClubEvent {
  return {
    cancelledAt: row.cancelled_at,
    id: row.id,
    title: row.title,
    start: row.start_date,
    end: row.end_date,
    place: row.place,
    detail: row.detail,
    description: row.description,
    kind: row.kind as ClubEvent["kind"],
    difficulty: row.difficulty as ClubEvent["difficulty"],
    organiser: row.organiser ? toOrganiser(row.organiser) : null,
    registrationMode: row.registration_mode as ClubEvent["registrationMode"],
    registrationStatus:
      row.registration_status as ClubEvent["registrationStatus"],
    detailsUnlocked: row.details_unlocked,
    meetingPoint: row.meeting_point,
    timeLabel: row.time_label,
    distance: row.distance,
    imageUrl: row.image_url,
    applyUrl: row.apply_url,
    published: row.published,
    updatedAt: row.updated_at,
  };
}
export function useEvents(officer = false, id?: string) {
  const { member } = useClub();
  const owner = member?.id;
  const key = `${owner}:${member?.role}:${member?.isOfficer}:${officer ? "officer" : "member"}:${id ?? "all"}`;
  const [snapshot, setSnapshot] = useState<{
    key: string;
    events: ClubEvent[];
    loaded: boolean;
    error: string | null;
  }>({ key: "", events: [], loaded: false, error: null });
  const [pulling, setPulling] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(
    async (fromPull = false) => {
      const version = ++request.current;
      setPulling(fromPull);
      try {
        if (owner && !officer) {
          const saved = await cachedEvents(owner, id).catch(() => []);
          if (request.current !== version) return;
          if (saved.length)
            setSnapshot((previous) =>
              previous.key === key && previous.loaded
                ? previous
                : { key, events: saved, loaded: true, error: null },
            );
        }
        const { data, error } = await database().rpc("app_events", {
          event_id: id ?? null,
          include_drafts: officer,
        });
        if (request.current !== version) return;
        if (error) throw error;
        const events = (data ?? []).map(toEvent);
        setSnapshot({
          key,
          events,
          loaded: true,
          error: null,
        });
        if (owner && !officer) {
          void cacheEvents(owner, events, id).catch(() => {});
          for (const event of upcomingEvents(events)) {
            if (canCheckIn(member, event))
              void ensureHikePrepared(owner, event.id).catch(() => {});
          }
        }
      } catch {
        if (request.current !== version) return;
        setSnapshot((previous) => ({
          key,
          // Keep public content visible offline; private meetup access must be revalidated.
          events:
            !officer && previous.key === key
              ? previous.events.map(offlineEvent)
              : [],
          loaded: true,
          error:
            "Events couldn’t be refreshed. Check your connection and try again.",
        }));
      } finally {
        if (request.current === version) setPulling(false);
      }
    },
    // Only identity/role changes affect event access or preparation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [officer, id, key, owner, member?.role, member?.isOfficer],
  );
  useFocusEffect(
    useCallback(() => {
      void refresh();
      return () => {
        request.current++;
      };
    }, [refresh]),
  );
  const current = snapshot.key === key;
  return {
    events: current ? snapshot.events : [],
    loading: !current || !snapshot.loaded,
    refreshing: current && snapshot.loaded && pulling,
    pullToRefresh: () => refresh(true),
    error: current ? snapshot.error : null,
    refresh,
  };
}
export async function saveEvent(
  input: EventInput,
  existing?: ClubEvent,
  publish = false,
) {
  if (publish && (!existing || existing.published))
    throw new Error("Save a draft before publishing.");
  if (!input.title.trim() || !input.place.trim())
    throw new Error("Add an event title and location.");
  if (
    !isRealDate(input.start) ||
    (input.end && (!isRealDate(input.end) || input.end < input.start))
  )
    throw new Error(
      "Use valid dates (YYYY-MM-DD), with the end on or after the start.",
    );
  meetingPointUrl(input.meetingPoint);
  const row = {
    organiser_id: input.organiserId,
    title: input.title.trim(),
    start_date: input.start,
    end_date: input.end || null,
    place: input.place.trim(),
    detail: input.detail,
    description: input.description,
    kind: input.kind,
    difficulty: input.difficulty,
    meeting_point: input.meetingPoint.trim(),
    time_label: input.timeLabel,
    distance: input.distance,
    image_url: httpsUrl(input.imageUrl ?? ""),
    apply_url: httpsUrl(input.applyUrl ?? ""),
    published: input.published,
    registration_mode: input.registrationMode,
  };
  const { data, error } =
    publish && existing
      ? await database().rpc("publish_app_event", {
          event_data: row,
          event_id: existing.id,
          expected_updated_at: existing.updatedAt,
        })
      : await database().rpc("save_app_event", {
          event_data: row,
          event_id: existing?.id ?? null,
          expected_updated_at: existing?.updatedAt ?? null,
        });
  if (error) throw error;
  if (!data) throw new Error("Event couldn’t be saved.");
  return data;
}

export async function registerForEvent(eventId: string) {
  const { error } = await database().rpc("register_for_event", {
    event_id: eventId,
  });
  if (error) throw error;
  void registerPush(true).catch(() => {});
}

export async function deleteEvent(event: ClubEvent) {
  // RLS restricts deletion to verified admins. Matching the loaded version
  // prevents deleting a hike another admin has changed in the meantime.
  const { data, error } = await database()
    .from("events")
    .delete()
    .eq("id", event.id)
    .eq("updated_at", event.updatedAt)
    .select("id");
  if (error) throw error;
  if (!data?.length)
    throw new Error(
      "This event changed or is no longer available. Reopen it before deleting.",
    );
}

export async function cancelRegistration(eventId: string) {
  const { error } = await database().rpc("cancel_event_registration", {
    event_id: eventId,
  });
  if (error) throw error;
}

export async function cancelEvent(event: ClubEvent) {
  const { error } = await database().rpc("cancel_app_event", {
    event_id: event.id,
    expected_updated_at: event.updatedAt,
  });
  if (error) throw error;
}
export async function eventAudience(
  eventId: string,
  action: "publish" | "change" | "cancel",
  includePending = false,
) {
  const { data, error } = await database().rpc("event_notification_audience", {
    event_id: eventId,
    action,
    include_pending: includePending,
  });
  if (error) throw error;
  return data ?? 0;
}
