import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { useClub } from "./club-provider";
import { database } from "./supabase";
import { localStore } from "./local-store";
import { subscribeCheckIns } from "./checkin-store";
import { accountRole } from "../domain/member-role";
import type { Leaderboard } from "../domain/leaderboard";

export function useLeaderboard() {
  const owner = useClub().member?.id;
  const revision = useRef(0);
  const [snapshot, setSnapshot] = useState<{
    owner: string;
    data: Leaderboard;
  } | null>(null);
  const [failure, setFailure] = useState<{
    owner: string;
    message: string;
  } | null>(null);
  const [pulling, setPulling] = useState(false);
  const refresh = useCallback(
    async (pull = false) => {
      if (!owner) return;
      const request = ++revision.current;
      if (pull) setPulling(true);
      try {
        const cached = await localStore.get(`${owner}/leaderboard`);
        if (request !== revision.current) return;
        if (cached) {
          try {
            const saved = JSON.parse(cached) as Leaderboard;
            setSnapshot((previous) =>
              previous?.owner === owner ? previous : { owner, data: saved },
            );
          } catch {
            /* Ignore corrupt cache and fetch the server snapshot. */
          }
        }
        const { data, error } = await database().rpc("hike_leaderboard");
        if (request !== revision.current) return;
        if (error) throw error;
        if (!data) throw new Error("No leaderboard response");
        const convert = (row: (typeof data.leaders)[number]) => ({
          id: row.id,
          name: row.name,
          avatarSeed: row.avatar_seed,
          isOfficer: row.role === "admin",
          role: accountRole(row.role, row.role === "admin"),
          rank: row.rank,
          hikes: row.hikes,
          tied: row.tied,
        });
        const next: Leaderboard = {
          leaders: data.leaders.map(convert),
          self: data.self ? convert(data.self) : null,
        };
        setSnapshot({ owner, data: next });
        setFailure(null);
        await localStore.set(`${owner}/leaderboard`, JSON.stringify(next));
      } catch (cause) {
        if (request !== revision.current) return;
        if (
          cause &&
          typeof cause === "object" &&
          "code" in cause &&
          cause.code === "42501"
        ) {
          setSnapshot(null);
          await localStore.remove(`${owner}/leaderboard`);
        }
        setFailure({ owner, message: "Leaderboard couldn’t be refreshed." });
      } finally {
        if (request === revision.current) setPulling(false);
      }
    },
    [owner],
  );
  useFocusEffect(
    useCallback(() => {
      void refresh();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const unsubscribe = subscribeCheckIns(() => {
        clearTimeout(timer);
        timer = setTimeout(() => void refresh(), 500);
      });
      const appState = AppState.addEventListener("change", (state) => {
        if (state === "active") void refresh();
      });
      return () => {
        revision.current++;
        clearTimeout(timer);
        unsubscribe();
        appState.remove();
        setPulling(false);
      };
    }, [refresh]),
  );
  return {
    data: snapshot && snapshot.owner === owner ? snapshot.data : null,
    error: failure && failure.owner === owner ? failure.message : null,
    refresh,
    refreshing: pulling,
  };
}
