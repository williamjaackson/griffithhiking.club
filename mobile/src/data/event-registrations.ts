import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { AppState } from "react-native";
import { useClub } from "./club-provider";
import { database } from "./supabase";
import { canManageEventRegistrations } from "../domain/member-role";
import type {
  EventRoster,
  EventRegistrant,
} from "../domain/event-registrations";

export function useEventRegistrations(eventId: string) {
  const { member } = useClub();
  const allowed = canManageEventRegistrations(member);
  const key = `${member?.id}:${allowed}:${eventId}`;
  const revision = useRef(0);
  const [state, setState] = useState<{
    key: string;
    data: EventRoster | null;
    error: string | null;
  }>({ key: "", data: null, error: null });
  const refresh = useCallback(async () => {
    if (!allowed || !eventId) return;
    const request = ++revision.current;
    try {
      const { data, error } = await database().rpc(
        "event_registration_roster",
        { event_id: eventId },
      );
      if (error) throw error;
      if (!data) throw new Error("No roster response");
      if (request === revision.current) setState({ key, data, error: null });
    } catch (cause) {
      if (request !== revision.current) return;
      const denied =
        cause &&
        typeof cause === "object" &&
        "code" in cause &&
        ["42501", "22023"].includes(String(cause.code));
      setState((previous) => ({
        key,
        data: !denied && previous.key === key ? previous.data : null,
        error: denied
          ? "Registration access unavailable."
          : "Registrations couldn’t be refreshed. Try again.",
      }));
    }
  }, [allowed, eventId, key]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      const listener = AppState.addEventListener("change", (state) => {
        if (state === "active") void refresh();
      });
      return () => {
        revision.current++;
        listener.remove();
      };
    }, [refresh]),
  );
  return {
    allowed,
    data: allowed && state.key === key ? state.data : null,
    error: allowed && state.key === key ? state.error : null,
    refresh,
  };
}
export async function manageEventRegistration(
  eventId: string,
  member: EventRegistrant,
  status: "confirmed" | "declined",
) {
  const { error } = await database().rpc("manage_event_registration", {
    event_id: eventId,
    member_id: member.id,
    new_status: status,
    expected_updated_at: member.updatedAt,
  });
  if (error)
    throw new Error(
      error.message || "Registration couldn’t be changed. Try again.",
    );
}
