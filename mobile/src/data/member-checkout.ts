import { getNetworkStateAsync } from "expo-network";
import { onlineCheckOut } from "./checkin-store";
import { nearbyCheckIn } from "./nearby";
import type { SavedPass } from "../domain/checkin";

// A return needs a durable acknowledgement from the server or organiser.
// Never queue a member's unconfirmed attempt as though they have returned.
export async function memberCheckOut(
  owner: string,
  pass: SavedPass,
  eventId: string,
) {
  try {
    const network = await getNetworkStateAsync().catch(() => null);
    if (
      network?.isConnected !== false &&
      network?.isInternetReachable !== false
    ) {
      try {
        return await onlineCheckOut(owner, eventId);
      } catch (error) {
        if (!(
          error &&
          typeof error === "object" &&
          "retryable" in error &&
          error.retryable === true
        ))
          throw error;
      }
    }
    return await nearbyCheckIn(owner, pass, { mode: "check-out", eventId });
  } catch (cause) {
    throw new Error(
      "Check-out wasn’t confirmed. Try again or show your QR code to an organiser.",
      { cause },
    );
  }
}
