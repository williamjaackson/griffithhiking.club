import { useRef } from "react";
import { Platform } from "react-native";
import type { MemberSummary } from "../domain/club";
import { openMemberProfile } from "./member-profile-link";
// Native iOS sheets must finish dismissing before presenting another drawer.
export function useDeferredMemberProfile() {
  const pending = useRef<MemberSummary | null>(null);
  const onDismiss = () => {
    const member = pending.current;
    pending.current = null;
    if (member) openMemberProfile(member);
  };
  return {
    onDismiss,
    open: (member: MemberSummary, close: () => void) => {
      pending.current = member;
      close();
      if (Platform.OS !== "ios") onDismiss();
    },
  };
}
