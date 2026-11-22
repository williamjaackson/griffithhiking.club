import { useMemo } from "react";
import { Image } from "expo-image";
import { SvgXml } from "react-native-svg";
import { View } from "react-native";
import { localAvatar } from "../domain/avatar";
import { avatarRoleLabels, type AvatarRole } from "../domain/avatar-accessory";
import { memberRole } from "../domain/member-role";
import type { Member } from "../domain/club";
import { colors } from "../theme";

// DiceBear Gaze, CC0 1.0. The stored hash draws the complete avatar locally.
const fallback = require("../../assets/images/avatar-fallback.png");
export function MemberAvatar({
  member,
  size = 44,
  role,
}: {
  member: Pick<Member, "avatarSeed" | "isOfficer" | "role"> | null;
  size?: number;
  // Presentation only; a picture never grants role permissions.
  role?: AvatarRole;
}) {
  const seed = member?.avatarSeed ?? null;
  const avatarRole = member?.isOfficer ? "admin" : (role ?? memberRole(member));
  const avatar = useMemo(() => (seed ? localAvatar(seed) : null), [seed]);
  const accessory =
    avatarRole === "default" ? null : avatar?.accessories[avatarRole];
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${avatarRoleLabels[avatarRole]} profile picture`}
      style={{ width: size, height: size }}
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          overflow: "hidden",
          backgroundColor: colors.pale,
        }}
      >
        {avatar ? (
          <SvgXml
            xml={avatar.xml}
            width={size}
            height={size}
            accessible={false}
          />
        ) : (
          <Image
            accessible={false}
            source={fallback}
            contentFit="contain"
            transition={0}
            style={{ width: size, height: size }}
          />
        )}
      </View>
      {accessory && (
        <Image
          source={{ uri: accessory }}
          accessible={false}
          pointerEvents="none"
          contentFit="contain"
          transition={0}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: size,
            height: size,
          }}
        />
      )}
    </View>
  );
}
