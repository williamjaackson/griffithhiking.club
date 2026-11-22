import type { PropsWithChildren } from "react";
import { Pressable, type StyleProp, type ViewStyle } from "react-native";
import { router } from "expo-router";
import type { MemberSummary } from "../domain/club";
export function openMemberProfile(member: MemberSummary) {
  router.push({
    pathname: "/member/[id]",
    params: {
      id: member.id,
      name: member.name,
      avatarSeed: member.avatarSeed ?? "",
      role: member.isOfficer ? "admin" : member.role,
    },
  });
}
export function MemberProfileLink({
  member,
  children,
  style,
}: PropsWithChildren<{ member: MemberSummary; style?: StyleProp<ViewStyle> }>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`View ${member.name}’s profile`}
      onPress={() => openMemberProfile(member)}
      style={({ pressed }) => [style, pressed && { opacity: 0.6 }]}
    >
      {children}
    </Pressable>
  );
}
