import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";
import { addNetworkStateListener } from "expo-network";
import { useFocusEffect } from "expo-router";
import {
  checkIns,
  checkOuts,
  checkInRemovals,
  checkOutRemovals,
  ensureHikePrepared,
  preparedHike,
  prepareHike,
  recordOwnCheckIn,
  subscribeCheckIns,
  syncCheckIns,
} from "./checkin-store";
import { verifyHostPermit } from "../domain/checkin-credential";
import type {
  CheckInRemoval,
  PreparedHike,
  StoredCheckIn,
} from "../domain/checkin";

export function useHikeCheckIn(owner: string, eventId: string) {
  const [snapshot, setSnapshot] = useState<PreparedHike | null>(null);
  const [records, setRecords] = useState<StoredCheckIn[]>([]);
  const [pendingUndos, setPendingUndos] = useState<CheckInRemoval[]>([]);
  const [departures, setDepartures] = useState<StoredCheckIn[]>([]);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selfError, setSelfError] = useState<string | null>(null);
  const [removalError, setRemovalError] = useState<string | null>(null);
  const latest = useRef<PreparedHike | null>(null);
  const manualRefresh = useRef<() => Promise<void>>(async () => {});
  const refreshPage = useCallback(() => manualRefresh.current(), []);
  const getSnapshot = useCallback(() => {
    if (!latest.current) throw new Error("Connect to load this event.");
    return latest.current;
  }, []);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      let refreshing: Promise<void> | null = null;
      // A deliberate removal lasts for this visit; navigating back starts a new one.
      let selfCheckedIn = false;
      const accept = (value: PreparedHike | null) => {
        if (!active) return;
        latest.current = value;
        setSnapshot(value);
      };
      const readLocal = async () => {
        const [cached, saved, removals, out, undone] = await Promise.all([
          preparedHike(owner, eventId),
          checkIns(owner, eventId),
          checkInRemovals(owner, eventId),
          checkOuts(owner, eventId),
          checkOutRemovals(owner, eventId),
        ]);
        if (!active) return;
        accept(cached);
        setRecords(saved);
        setDepartures(out);
        setPendingUndos(undone.filter((r) => r.status === "pending"));
        setRemovalError(
          [...removals, ...undone].find((r) => r.error)?.error ?? null,
        );
        if (cached) setLoading(false);
      };
      const checkInSelf = async () => {
        if (!active || !latest.current || selfCheckedIn) return;
        try {
          verifyHostPermit(latest.current.permit, latest.current.keys);
        } catch {
          return;
        }
        try {
          await recordOwnCheckIn(owner, latest.current);
          selfCheckedIn = true;
          if (active) setSelfError(null);
          void syncCheckIns(owner).catch(() => {});
        } catch (cause) {
          if (active)
            setSelfError(
              cause instanceof Error
                ? cause.message
                : "Your check-in could not be saved. Try reopening this event.",
            );
        }
      };
      const refresh = (force = false): Promise<void> => {
        if (refreshing)
          return force ? refreshing.then(() => refresh(true)) : refreshing;
        if (!active || AppState.currentState !== "active")
          return Promise.resolve();
        refreshing = (async () => {
          try {
            await readLocal();
            await checkInSelf();
            await syncCheckIns(owner);
            const fresh = await (force
              ? prepareHike(owner, eventId)
              : ensureHikePrepared(owner, eventId));
            if (!active) return;
            accept(fresh);
            setOffline(false);
            setError(null);
            await checkInSelf();
            await readLocal();
          } catch (cause) {
            if (!active) return;
            if (
              cause &&
              typeof cause === "object" &&
              "status" in cause &&
              cause.status === 403
            ) {
              accept(null);
              setError("You no longer have check-in access to this event.");
            } else {
              setOffline(true);
              try {
                if (!latest.current) throw new Error();
                verifyHostPermit(latest.current.permit, latest.current.keys);
                setError(null); // A usable saved hike needs no connection warning.
              } catch {
                setError(
                  "Connect to load this event before checking people in.",
                );
              }
            }
          } finally {
            if (active) setLoading(false);
          }
        })().finally(() => {
          refreshing = null;
        });
        return refreshing;
      };
      manualRefresh.current = () => refresh(true);
      void refresh();
      const timer = setInterval(() => void refresh(true), 15_000);
      const network = addNetworkStateListener((state) => {
        if (state.isConnected && state.isInternetReachable !== false)
          void refresh(true);
      });
      const appState = AppState.addEventListener("change", (state) => {
        if (state === "active") void refresh();
      });
      const unsubscribe = subscribeCheckIns(
        () => void readLocal().catch(() => {}),
      );
      return () => {
        active = false;
        manualRefresh.current = async () => {};
        clearInterval(timer);
        appState.remove();
        network.remove();
        unsubscribe();
      };
    }, [owner, eventId]),
  );
  let ready = false;
  try {
    ready =
      snapshot !== null &&
      verifyHostPermit(snapshot.permit, snapshot.keys).sub === owner;
  } catch {
    /* Automatically renewed when connected. */
  }
  return {
    snapshot,
    records,
    departures,
    pendingUndos,
    offline,
    loading,
    error: error ?? selfError ?? removalError,
    ready,
    getSnapshot,
    refresh: refreshPage,
  };
}
