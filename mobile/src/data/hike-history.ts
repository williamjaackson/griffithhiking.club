import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { useClub } from "./club-provider";
import { database } from "./supabase";
import { localStore } from "./local-store";
import {
  checkIns,
  checkInRemovals,
  issuerKeys,
  subscribeCheckIns,
} from "./checkin-store";
import { verifyReceipt } from "../domain/checkin-credential";
import { toEvent } from "./events";
import type { Database } from "./database.types";
import type { AttendedHike } from "../components/hike-history";
type EventRow =
  Database["public"]["Functions"]["app_events"]["Returns"][number];
async function mergedHistory(owner: string): Promise<AttendedHike[]> {
  const cached = await localStore.get(`${owner}/history`);
  const hikes: AttendedHike[] = cached ? JSON.parse(cached) : [];
  const removals = (await checkInRemovals(owner)).filter(
    (r) => r.memberId === owner && r.status !== "rejected",
  );
  const byEvent = new Map(
    hikes
      .filter(
        (hike) =>
          !removals.some(
            (r) =>
              r.eventId === hike.event.id && r.at >= (hike.checkedInAt ?? 0),
          ),
      )
      .map((hike) => [hike.event.id, hike]),
  );
  const keys = await issuerKeys(owner);
  for (const record of await checkIns(owner)) {
    if (
      record.memberId !== owner ||
      record.status === "rejected" ||
      byEvent.has(record.eventId)
    )
      continue;
    try {
      const { host } = verifyReceipt(record.receipt, keys);
      byEvent.set(host.event, {
        checkedInAt: record.receipt.at,
        distanceKm: host.distanceKm,
        event: {
          id: host.event,
          title: host.title,
          start: host.start,
          end: null,
          place: "",
          detail: "",
          description: "",
          kind: host.kind,
          difficulty: null,
          organiser: null,
          registrationMode: "open",
          registrationStatus: "confirmed",
          detailsUnlocked: false,
          meetingPoint: "",
          timeLabel: "",
          distance: host.distanceKm === null ? "" : `${host.distanceKm} km`,
          imageUrl: null,
          applyUrl: null,
          published: true,
          updatedAt: new Date(record.receipt.at * 1000).toISOString(),
        },
      });
    } catch {
      /* Do not count records that cannot be verified. */
    }
  }
  return [...byEvent.values()].sort((a, b) =>
    b.event.start.localeCompare(a.event.start),
  );
}
export function useHikeHistory() {
  const { member } = useClub();
  const owner = member?.id;
  const generation = useRef(0);
  const [snapshot, setSnapshot] = useState<{
    owner: string;
    hikes: AttendedHike[];
  } | null>(null);
  const refresh = useCallback(
    async (online = true) => {
      if (!owner) return;
      const request = online ? ++generation.current : generation.current;
      const local = await mergedHistory(owner);
      if (generation.current === request) setSnapshot({ owner, hikes: local });
      if (!online) return;
      const { data, error } = await database().rpc("my_hike_history");
      if (error || generation.current !== request) return;
      const rows = data as unknown as {
        event: EventRow;
        distanceKm: number | null;
        checkedInAt: number;
      }[];
      if (!Array.isArray(rows)) return;
      await localStore.set(
        `${owner}/history`,
        JSON.stringify(
          rows.map((row) => ({
            event: toEvent(row.event),
            distanceKm: row.distanceKm,
            checkedInAt: row.checkedInAt,
          })),
        ),
      );
      const merged = await mergedHistory(owner);
      if (generation.current === request) setSnapshot({ owner, hikes: merged });
    },
    [owner],
  );
  useFocusEffect(
    useCallback(() => {
      void refresh().catch(() => {});
      return () => {
        generation.current++;
      };
    }, [refresh]),
  );
  useEffect(
    () => subscribeCheckIns(() => void refresh(false).catch(() => {})),
    [refresh],
  );
  const hikes = snapshot && snapshot.owner === owner ? snapshot.hikes : null;
  const stats = hikes
    ? {
        hikes: hikes.length,
        distanceKm: hikes.reduce(
          (sum, hike) => sum + (hike.distanceKm ?? 0),
          0,
        ),
        longestHikeKm: Math.max(
          0,
          ...hikes.map((hike) => hike.distanceKm ?? 0),
        ),
      }
    : null;
  return { hikes, stats, refresh };
}
