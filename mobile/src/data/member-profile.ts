import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { useClub } from "./club-provider";
import { database } from "./supabase";
import type { MemberProfile } from "../domain/member-profile";
export function useMemberProfile(id: string) {
  const viewer = useClub().member;
  const key = `${viewer?.id}:${viewer?.isOfficer}:${id}`;
  const generation = useRef(0);
  const [state, setState] = useState<{
    key: string;
    data: MemberProfile | null;
    error: string | null;
  }>({ key: "", data: null, error: null });
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    // Contacts stay in memory for this open drawer only, and are re-authorised on return.
    setState({ key, data: null, error: null });
    try {
      const { data, error } = await database().rpc("member_profile", {
        target_member: id,
      });
      if (error) throw error;
      if (!data || data.id !== id) throw new Error("Member unavailable.");
      if (request === generation.current) setState({ key, data, error: null });
    } catch (error) {
      if (request === generation.current)
        setState({
          key,
          data: null,
          error:
            error &&
            typeof error === "object" &&
            "code" in error &&
            error.code === "42501"
              ? "An active membership is required."
              : "Connect to load this profile.",
        });
    }
  }, [id, key]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      const listener = AppState.addEventListener("change", (state) => {
        if (state === "active") void refresh();
        else {
          generation.current++;
          setState({ key, data: null, error: null });
        }
      });
      return () => {
        generation.current++;
        setState({ key, data: null, error: null });
        listener.remove();
      };
    }, [refresh, key]),
  );
  const current = state.key === key;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    refresh,
  };
}
