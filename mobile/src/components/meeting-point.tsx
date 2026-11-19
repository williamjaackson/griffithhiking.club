import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { meetingPointUrl } from "../domain/meeting-point";
import { ErrorText, useAction } from "./forms";
import { Icon } from "./ui";
import { colors } from "../theme";

export function MeetingPoint({ value }: { value: string }) {
  const action = useAction();
  const isLink = /^[a-z][a-z\d+.-]*:/i.test(value.trim());
  return (
    <View>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Meeting point. Open in Maps"
        disabled={action.busy}
        onPress={() =>
          void action.run(async () => {
            const url = meetingPointUrl(value);
            if (url) await Linking.openURL(url);
          })
        }
        style={({ pressed }) => [
          styles.card,
          (pressed || action.busy) && { opacity: 0.6 },
        ]}
      >
        <View style={styles.mapIcon}>
          <Icon name="map-outline" size={28} color={colors.olive} />
        </View>
        <View style={styles.copy}>
          <Text style={styles.title}>Meeting point</Text>
          {!isLink && <Text style={styles.place}>{value}</Text>}
          <Text style={styles.open}>Open in Maps</Text>
        </View>
        <Icon name="open-outline" size={18} color={colors.olive} />
      </Pressable>
      <ErrorText message={action.error} />
    </View>
  );
}
const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 16,
  },
  mapIcon: {
    width: 54,
    height: 54,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.pale,
  },
  copy: { flex: 1, gap: 5 },
  title: {
    color: colors.forest,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: "600",
  },
  place: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  open: { color: colors.olive, fontSize: 12, lineHeight: 18 },
});
