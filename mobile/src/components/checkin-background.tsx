import { useEffect } from "react";
import { AppState } from "react-native";
import { addNetworkStateListener } from "expo-network";
import { useClub } from "../data/club-provider";
import { syncCheckIns } from "../data/checkin-store";
export function CheckInBackground() {
  const { member, session } = useClub();
  const owner = member?.id;
  useEffect(() => {
    if (!owner || !session) return;
    const sync = () => {
      if (AppState.currentState === "active")
        void syncCheckIns(owner).catch(() => {});
    };
    sync();
    const timer = setInterval(sync, 30_000);
    const network = addNetworkStateListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) sync();
    });
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") sync();
    });
    return () => {
      clearInterval(timer);
      listener.remove();
      network.remove();
    };
  }, [owner, session]);
  return null;
}
