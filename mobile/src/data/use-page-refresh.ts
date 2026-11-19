import { useRef, useState } from "react";
import { useClub } from "./club-provider";
import { syncCheckIns } from "./checkin-store";

type Loader = () => Promise<unknown>;
// One user gesture owns one spinner. Reconcile queued attendance before reading
// server totals, then attempt every page loader even if another request fails.
export function usePageRefresh(
  loaders: Loader[],
  {
    attendance = true,
    onStart,
  }: { attendance?: boolean; onStart?: () => void } = {},
) {
  const { member, refreshAccount } = useClub();
  const pending = useRef<Promise<void> | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    if (pending.current) return pending.current;
    onStart?.();
    setRefreshing(true);
    const work = (async () => {
      const prerequisites: Loader[] = [refreshAccount];
      if (attendance && member)
        prerequisites.push(() => syncCheckIns(member.id));
      await Promise.allSettled(
        prerequisites.map((load) => Promise.resolve().then(load)),
      );
      await Promise.allSettled(
        loaders.map((load) => Promise.resolve().then(load)),
      );
    })().finally(() => {
      pending.current = null;
      setRefreshing(false);
    });
    pending.current = work;
    return work;
  };
  return { refreshing, refresh };
}
