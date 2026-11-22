import { Linking, StyleSheet, Text } from "react-native";
import type { MemberSummary } from "../domain/club";
import { openMemberProfile } from "./member-profile-link";
import { colors } from "../theme";
export function ChatMessageText({
  body,
  own = false,
  mentions = [],
  mentionEveryone = false,
}: {
  body: string;
  own?: boolean;
  mentions?: MemberSummary[];
  mentionEveryone?: boolean;
}) {
  const escaped = mentions.map((person) =>
    `@${person.name}`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  if (mentionEveryone) escaped.push("@everyone");
  const parts = body.split(
    new RegExp(
      `(https?:\\/\\/[^\\s]+${escaped.length ? "|" + escaped.sort((a, b) => b.length - a.length).join("|") : ""})`,
      "g",
    ),
  );
  return (
    <Text style={[styles.body, own && { color: colors.card }]}>
      {parts.map((part, index) => {
        if (mentionEveryone && part === "@everyone")
          return (
            <Text
              key={index}
              style={{
                fontWeight: "700",
                color: own ? colors.card : colors.olive,
              }}
            >
              {part}
            </Text>
          );
        const person = mentions.find((person) => part === `@${person.name}`);
        if (person)
          return (
            <Text
              key={index}
              accessibilityRole="link"
              onPress={() => openMemberProfile(person)}
              style={{
                fontWeight: "700",
                color: own ? colors.card : colors.olive,
              }}
            >
              {part}
            </Text>
          );
        return /^https?:\/\//.test(part) ? (
          <Text
            key={index}
            accessibilityRole="link"
            style={{ textDecorationLine: "underline" }}
            onPress={() => void Linking.openURL(part).catch(() => {})}
          >
            {part}
          </Text>
        ) : (
          part
        );
      })}
    </Text>
  );
}
const styles = StyleSheet.create({
  body: { fontSize: 16, lineHeight: 23, color: colors.ink },
});
