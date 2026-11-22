import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { useClub } from "./club-provider";
import {
  checkIns,
  checkOuts,
  issuerKeys,
  refreshOwnAttendance,
  subscribeCheckIns,
} from "./checkin-store";
import { stillOut } from "../domain/checkin";
import { verifyReceipt } from "../domain/checkin-credential";
export function useMemberAttendance() {
  const owner = useClub().member?.id;
  const revision = useRef(0);
  const [snapshot, setSnapshot] = useState<{
    owner: string;
    active: { eventId: string; title: string; at: number }[];
  } | null>(null);
  const read = useCallback(async () => {
    if (!owner) return;
    const request = ++revision.current;
    const [ins, outs, keys] = await Promise.all([
      checkIns(owner),
      checkOuts(owner),
      issuerKeys(owner),
    ]);
    const active = stillOut(ins, outs)
      .filter((r) => r.memberId === owner)
      .flatMap((record) => {
        try {
          const { host } = verifyReceipt(record.receipt, keys);
          return [
            { eventId: host.event, title: host.title, at: record.receipt.at },
          ];
        } catch {
          return [];
        }
      })
      .sort((a, b) => b.at - a.at);
    if (request === revision.current) setSnapshot({ owner, active });
  }, [owner]);
  useFocusEffect(
    useCallback(() => {
      void read().catch(() => {});
      let fetching = false;
      const refresh = async () => {
        if (!owner || fetching || AppState.currentState !== "active") return;
        fetching = true;
        try {
          // QR scans happen on another phone. Import the server receipt while
          // the member is looking at their pass, without resetting visible state.
          await refreshOwnAttendance(owner);
        } catch {
          // Preserve the last verified attendance when the signal disappears.
        } finally {
          fetching = false;
        }
      };
      void refresh();
      const timer = setInterval(() => void refresh(), 5_000);
      const listener = AppState.addEventListener("change", (state) => {
        if (state === "active") void refresh();
      });
      return () => {
        clearInterval(timer);
        listener.remove();
      };
    }, [read, owner]),
  );
  useEffect(() => subscribeCheckIns(() => void read().catch(() => {})), [read]);
  return snapshot && snapshot.owner === owner ? snapshot.active : [];
}
