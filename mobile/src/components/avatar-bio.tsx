import { StyleSheet, Text, View } from "react-native";
import type { MemberSummary } from "../domain/club";
import { MemberAvatar } from "./member-avatar";
import { colors } from "../theme";
export function AvatarBio({
  member,
  bio,
  size = 100,
}: {
  member: MemberSummary;
  bio?: string;
  size?: number;
}) {
  return (
    <View style={styles.container}>
      <MemberAvatar member={member} size={size} />
      {Boolean(bio?.trim()) && (
        <>
          {/* Anchor to the avatar, independently of the bubble’s text width. */}
          <View style={[styles.tail, { top: size - 14 }]} />
          <View style={styles.bubble}>
            <Text style={styles.text}>{bio}</Text>
          </View>
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    width: "100%",
  },
  bubble: {
    backgroundColor: "#fff",
    borderRadius: 7,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minWidth: 92,
    maxWidth: 240,
    marginTop: -8,
  },
  tail: {
    position: "absolute",
    left: "50%",
    marginLeft: -18,
    width: 12,
    height: 12,
    borderRadius: 1.5,
    backgroundColor: "#fff",
    transform: [{ rotate: "45deg" }],
  },
  text: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600",
    textAlign: "center",
  },
});
