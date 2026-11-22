import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Icon } from "./ui";
import { RegistrationLabel, registrationLabels } from "./registration-label";
import { DifficultyRating } from "./difficulty-rating";
import {
  difficultyLabels,
  formatDate,
  isTrailEvent,
  type ClubEvent,
} from "../domain/club";
import { images } from "../data/images";
import { colors, fonts } from "../theme";

export function EventCard({
  event,
  distance = event.distance,
  showYear = false,
  onPress,
}: {
  event: ClubEvent;
  distance?: string;
  showYear?: boolean;
  onPress?: () => void;
}) {
  const date = new Date(`${event.start}T00:00:00Z`);
  const confirmed = event.registrationStatus === "confirmed";
  const pending = event.registrationStatus === "pending";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${formatDate(event.start)}, ${event.published ? registrationLabels[event.registrationMode] : "Draft"}${event.difficulty ? `, ${difficultyLabels[event.difficulty]}` : ""}${confirmed ? ", You’re registered" : pending ? ", Awaiting approval" : ""}`}
      onPress={
        onPress ??
        (() =>
          router.push({ pathname: "/events/[id]", params: { id: event.id } }))
      }
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}
    >
      <View>
        <Image
          source={
            event.imageUrl
              ? { uri: event.imageUrl }
              : !isTrailEvent(event.kind)
                ? images.social
                : images.hero
          }
          style={styles.photo}
        />
        <View style={styles.registrationBadge}>
          <View style={{ maxWidth: "100%" }}>
            {event.published ? (
              <RegistrationLabel mode={event.registrationMode} />
            ) : (
              <Text style={styles.draftBadge}>Draft</Text>
            )}
          </View>
        </View>
        <View style={styles.dateBadge}>
          <Text style={styles.day}>{date.getUTCDate()}</Text>
          <Text style={styles.month}>
            {date.toLocaleDateString("en-AU", {
              month: "short",
              timeZone: "UTC",
            })}
          </Text>
          {event.end && event.end !== event.start && (
            <Text style={styles.year}>
              –{" "}
              {new Date(`${event.end}T00:00:00Z`).toLocaleDateString("en-AU", {
                day: "numeric",
                month: "short",
                timeZone: "UTC",
              })}
            </Text>
          )}
          {showYear && <Text style={styles.year}>{date.getUTCFullYear()}</Text>}
        </View>
      </View>
      <View style={styles.cardBody}>
        <Text style={styles.eventTitle}>{event.title}</Text>
        <View style={styles.location}>
          <Icon name="location-outline" size={15} color={colors.muted} />
          <Text style={styles.place}>{event.place}</Text>
        </View>
        {(Boolean(distance) || event.difficulty || confirmed || pending) && (
          <View style={styles.cardFooter}>
            <View style={styles.eventMeta}>
              {Boolean(distance) && <Text style={styles.meta}>{distance}</Text>}
              {event.difficulty && (
                <DifficultyRating level={event.difficulty} />
              )}
            </View>
            {confirmed && (
              <Icon name="checkmark" size={26} color={colors.olive} />
            )}
            {pending && (
              <Icon name="time-outline" size={24} color={colors.muted} />
            )}
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  draftBadge: {
    backgroundColor: colors.card,
    color: colors.forest,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    fontSize: 12,
    fontWeight: "600",
  },
  card: { backgroundColor: colors.card, borderRadius: 18, overflow: "hidden" },
  photo: { width: "100%", height: 164 },
  registrationBadge: {
    position: "absolute",
    top: 14,
    right: 14,
    left: 80,
    alignItems: "flex-end",
  },
  dateBadge: {
    position: "absolute",
    top: 14,
    left: 14,
    minWidth: 52,
    borderRadius: 12,
    backgroundColor: colors.card,
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: "center",
  },
  day: {
    color: colors.forest,
    fontSize: 25,
    lineHeight: 29,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  month: { color: colors.forest, fontSize: 12, lineHeight: 17 },
  cardBody: { padding: 18, gap: 8 },
  eventTitle: {
    fontFamily: fonts.editorial,
    color: colors.ink,
    fontSize: 27,
    lineHeight: 32,
  },
  location: { flexDirection: "row", alignItems: "flex-start", gap: 5 },
  place: { color: colors.muted, fontSize: 13, lineHeight: 18, flex: 1 },
  year: { color: colors.muted, fontSize: 10, lineHeight: 14 },
  cardFooter: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
    marginTop: 4,
  },
  eventMeta: {
    flex: 1,
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  meta: {
    color: colors.forest,
    backgroundColor: colors.pale,
    fontSize: 12,
    lineHeight: 18,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
});
