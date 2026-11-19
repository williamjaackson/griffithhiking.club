import { openEventChat, useChats } from "../../data/chats";
import { EventRegistrationCounts } from "../../components/event-registration-counts";
import { useEventRegistrations } from "../../data/event-registrations";
import { MemberProfileLink } from "../../components/member-profile-link";
import { usePageRefresh } from "../../data/use-page-refresh";
import { canCheckIn } from "../../domain/checkin";
import { MemberAvatar } from "../../components/member-avatar";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import {
  Body,
  Button,
  EmptyState,
  Icon,
  LoadingScreen,
  Page,
  Section,
} from "../../components/ui";
import { RegistrationLabel } from "../../components/registration-label";
import { MeetingPoint } from "../../components/meeting-point";
import { DifficultyRating } from "../../components/difficulty-rating";
import { ErrorText, useAction } from "../../components/forms";
import { EventRegistration } from "../../components/event-registration";
import { useClub } from "../../data/club-provider";
import {
  canEditEvents,
  hasPriorityRegistration,
} from "../../domain/member-role";
import { useEvents } from "../../data/events";
import { formatDate, upcomingEvents, isTrailEvent } from "../../domain/club";
import { images } from "../../data/images";
import { colors, typography } from "../../theme";

export default function EventDetails() {
  const { member } = useClub();
  const chatAction = useAction();
  const chats = useChats();
  const priority = hasPriorityRegistration(member);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { events, loading, error, refresh } = useEvents(false, id);
  const roster = useEventRegistrations(id);
  const refreshEvent = async () => {
    await Promise.all([refresh(), roster.refresh()]);
  };
  const page = usePageRefresh([refresh, roster.refresh, chats.refresh]);
  const unread =
    chats.channels.find((channel) => channel.eventId === id)?.unread ?? 0;
  const event = events[0];
  const header = (
    <Stack.Screen
      options={{
        headerRight: () =>
          !loading &&
          event &&
          !error &&
          !event.cancelledAt &&
          canEditEvents(member) ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Edit event"
              hitSlop={12}
              onPress={() =>
                router.push({
                  pathname: "/admin/edit-hike",
                  params: { id: event.id },
                })
              }
            >
              <Icon name="settings-outline" size={23} color={colors.forest} />
            </Pressable>
          ) : null,
      }}
    />
  );
  if (loading)
    return (
      <>
        {header}
        <LoadingScreen />
      </>
    );
  if (!event)
    return (
      <Page
        detail
        refreshing={page.refreshing}
        onRefresh={() => void page.refresh()}
      >
        {header}
        <EmptyState title="Event unavailable" message={error || undefined} />
        <Section>
          <Button onPress={() => void refresh()}>Try again</Button>
        </Section>
      </Page>
    );
  const showScan = !event.cancelledAt && canCheckIn(member, event);
  const showChat =
    event.registrationStatus === "confirmed" ||
    Boolean(member && event.organiser?.id === member.id);
  const showRegistration =
    !event.cancelledAt &&
    (upcomingEvents([event]).length > 0 ||
      event.registrationStatus === "confirmed");
  return (
    <Page
      refreshing={page.refreshing}
      onRefresh={() => void page.refresh()}
      detail
      footer={
        showChat || (!error && showRegistration) || showScan ? (
          <View style={{ gap: 10 }}>
            <View style={styles.footerActions}>
              <View style={{ flex: 1, minWidth: 0 }}>
                {!error && showRegistration && (
                  <EventRegistration event={event} refresh={refreshEvent} />
                )}
              </View>
              {showChat && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Event chat${unread ? `, ${unread} unread` : ""}`}
                  disabled={chatAction.busy}
                  onPress={() =>
                    void chatAction.run(() => openEventChat(event.id))
                  }
                  style={({ pressed }) => [
                    styles.actionButton,
                    (pressed || chatAction.busy) && { opacity: 0.55 },
                  ]}
                >
                  <Icon
                    name="chatbubbles-outline"
                    size={23}
                    color={colors.forest}
                  />
                  {unread > 0 && (
                    <View style={styles.unreadBadge}>
                      <Text style={styles.unreadText}>
                        {unread > 99 ? "99+" : unread}
                      </Text>
                    </View>
                  )}
                </Pressable>
              )}
              {showScan && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Scan"
                  onPress={() =>
                    router.push({
                      pathname: "/check-in/[id]",
                      params: { id: event.id },
                    })
                  }
                  style={({ pressed }) => [
                    styles.actionButton,
                    pressed && { opacity: 0.55 },
                  ]}
                >
                  <Icon name="scan-outline" size={23} color={colors.forest} />
                </Pressable>
              )}
            </View>
          </View>
        ) : undefined
      }
    >
      {header}
      <Section>
        <ErrorText message={error || chatAction.error} />
        {event.cancelledAt && (
          <View style={styles.selectionNote}>
            <Icon name="close-circle-outline" size={22} color="#a8382c" />
            <Text style={[styles.selectionLead, { color: "#a8382c" }]}>
              Event cancelled
            </Text>
          </View>
        )}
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
        <View style={styles.identity}>
          <RegistrationLabel mode={event.registrationMode} />
          <Text accessibilityRole="header" style={styles.title}>
            {event.title}
          </Text>
          <View style={styles.line}>
            <Icon name="location-outline" size={17} color={colors.olive} />
            <Text style={styles.place}>{event.place}</Text>
          </View>
        </View>
        {event.organiser && (
          <MemberProfileLink member={event.organiser} style={styles.organiser}>
            <MemberAvatar member={event.organiser} size={40} />
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.organiserLabel}>Organiser</Text>
              <Text style={styles.organiserName}>{event.organiser.name}</Text>
            </View>
          </MemberProfileLink>
        )}
        {roster.allowed && (
          <>
            <EventRegistrationCounts
              eventId={event.id}
              approval={event.registrationMode === "approval"}
              data={roster.data}
            />
            <ErrorText message={roster.error} />
          </>
        )}
        <View style={styles.facts}>
          <View style={styles.line}>
            <Icon name="calendar-outline" size={21} color={colors.olive} />
            <Text style={styles.factText}>
              {formatDate(event.start)}
              {event.end && event.end !== event.start
                ? `\n– ${formatDate(event.end)}`
                : ""}
            </Text>
          </View>
          {event.detailsUnlocked && Boolean(event.timeLabel) && (
            <View style={styles.line}>
              <Icon name="time-outline" size={21} color={colors.olive} />
              <Text style={styles.factText}>{event.timeLabel}</Text>
            </View>
          )}
          {(event.distance || event.difficulty) && (
            <View style={styles.trailFacts}>
              {Boolean(event.distance) && (
                <View style={styles.distance}>
                  <Icon
                    name="footsteps-outline"
                    size={21}
                    color={colors.olive}
                  />
                  <Text style={styles.distanceValue}>{event.distance}</Text>
                </View>
              )}
              {event.difficulty && (
                <DifficultyRating level={event.difficulty} showLabel />
              )}
            </View>
          )}
        </View>
        {event.registrationMode === "approval" && !priority && (
          <View style={styles.selectionNote}>
            <Icon
              name="information-circle-outline"
              size={21}
              color={colors.olive}
            />
            <Text style={styles.selectionCopy}>
              <Text style={styles.selectionLead}>
                Places on this event are limited.{" "}
              </Text>
              Joining open events when you can helps us get to know you and may
              improve your chances of being selected.
            </Text>
          </View>
        )}
        {Boolean(event.description || event.detail) && (
          <Body>{event.description || event.detail}</Body>
        )}
        {event.description &&
          event.detail &&
          event.detail !== event.description && <Body>{event.detail}</Body>}
        {event.detailsUnlocked && Boolean(event.meetingPoint.trim()) && (
          <MeetingPoint value={event.meetingPoint} />
        )}
        {!event.cancelledAt && !event.detailsUnlocked && (
          <View style={styles.locked}>
            <Icon name="lock-closed-outline" size={24} color={colors.olive} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.lockedTitle}>Time & meeting point</Text>
              <Text style={styles.lockedNote}>
                {error
                  ? "Reconnect to view these details"
                  : event.registrationMode === "approval" && !priority
                    ? "Available once approved"
                    : "Available after registration"}
              </Text>
            </View>
          </View>
        )}
      </Section>
    </Page>
  );
}
const styles = StyleSheet.create({
  unreadBadge: {
    position: "absolute",
    top: 0,
    right: 0,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.olive,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadText: { color: colors.card, fontSize: 10, fontWeight: "700" },
  kindRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  organiser: { flexDirection: "row", alignItems: "center", gap: 12 },
  organiserLabel: { color: colors.muted, fontSize: 12 },
  organiserName: {
    color: colors.forest,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "600",
  },
  footerActions: { flexDirection: "row", alignItems: "flex-end", gap: 10 },
  actionButton: {
    width: 50,
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.pale,
  },
  selectionNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 16,
    borderRadius: 14,
    backgroundColor: colors.pale,
  },
  selectionCopy: {
    flex: 1,
    color: colors.forest,
    fontSize: 13,
    lineHeight: 20,
  },
  selectionLead: { fontWeight: "600" },
  locked: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
  },
  lockedTitle: { color: colors.forest, fontSize: 15, fontWeight: "600" },
  lockedNote: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  photo: { width: "100%", height: 210, borderRadius: 20 },
  identity: { gap: 12, marginTop: 4 },
  title: {
    ...typography.display,
    fontSize: 34,
    lineHeight: 43,
    color: colors.forest,
  },
  line: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  place: { flex: 1, color: colors.muted, fontSize: 14, lineHeight: 20 },
  facts: {
    backgroundColor: colors.card,
    borderRadius: 18,
    padding: 18,
    gap: 18,
  },
  factText: { flex: 1, color: colors.ink, fontSize: 14, lineHeight: 21 },
  trailFacts: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 16,
  },
  distance: { flexDirection: "row", alignItems: "center", gap: 8 },
  distanceValue: {
    color: colors.forest,
    fontSize: 17,
    lineHeight: 24,
    fontWeight: "500",
  },
});
