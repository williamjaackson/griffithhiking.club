import { Popup as Modal } from "./popup";
import { useChats } from "../data/chats";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useClub } from "../data/club-provider";
import { hasPriorityRegistration } from "../domain/member-role";
import { cancelRegistration, registerForEvent } from "../data/events";
import type { ClubEvent } from "../domain/club";
import { upcomingEvents } from "../domain/club";
import { colors } from "../theme";
import { ErrorText, useAction } from "./forms";
import { Body, Button, Icon } from "./ui";

export function EventRegistration({
  event,
  refresh,
}: {
  event: ClubEvent;
  refresh: () => Promise<void>;
}) {
  const { member } = useClub();
  const chats = useChats();
  const priority = hasPriorityRegistration(member);
  const action = useAction();
  const [optionsOpen, setOptionsOpen] = useState(false);
  const status = event.registrationStatus;
  const upcoming = upcomingEvents([event]).length > 0;
  const registered =
    status === "confirmed" || (status === "pending" && !priority);
  const statusLabel =
    status === "confirmed"
      ? "You’re registered"
      : status === "pending"
        ? "Awaiting approval"
        : event.registrationMode === "open"
          ? "Registration removed"
          : "Not selected";
  const statusContent = (
    <>
      <Icon
        name={
          status === "confirmed"
            ? "checkmark-circle-outline"
            : status === "pending"
              ? "time-outline"
              : "close-circle-outline"
        }
        size={22}
        color={colors.olive}
      />
      <Text style={styles.statusText}>{statusLabel}</Text>
    </>
  );
  return (
    <View style={{ gap: 10 }}>
      {!optionsOpen && <ErrorText message={action.error} />}
      {registered && upcoming ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={statusLabel}
          accessibilityHint="View registration options"
          accessibilityState={{ disabled: action.busy }}
          disabled={action.busy}
          onPress={() => setOptionsOpen(true)}
          style={({ pressed }) => [
            styles.status,
            styles.statusButton,
            (pressed || action.busy) && { opacity: 0.55 },
          ]}
        >
          {statusContent}
          <Icon name="chevron-down" size={17} color={colors.olive} />
        </Pressable>
      ) : registered || status === "declined" ? (
        <View style={styles.status} accessibilityLiveRegion="polite">
          {statusContent}
        </View>
      ) : upcoming ? (
        <Button
          disabled={action.busy}
          onPress={() =>
            void action.run(async () => {
              await registerForEvent(event.id);
              await Promise.all([refresh(), chats.refresh()]);
            })
          }
        >
          {action.busy
            ? "Please wait…"
            : event.registrationMode === "approval" && !priority
              ? "Request a place"
              : "Register"}
        </Button>
      ) : null}
      <Modal
        transparent
        visible={optionsOpen}
        onRequestClose={() => {
          if (!action.busy) setOptionsOpen(false);
        }}
      >
        <View style={styles.overlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close popup"
            accessibilityState={{ disabled: action.busy }}
            disabled={action.busy}
            onPress={() => setOptionsOpen(false)}
          />
          <View style={styles.dialog} accessibilityViewIsModal>
            <Text accessibilityRole="header" style={styles.dialogTitle}>
              {statusLabel}
            </Text>
            {event.registrationMode === "approval" &&
              !priority &&
              status === "confirmed" && (
                <Body>
                  If you cancel and request a place again, it will need
                  approval.
                </Body>
              )}
            <ErrorText message={action.error} />
            <Button
              destructive
              disabled={action.busy}
              onPress={() =>
                void action.run(async () => {
                  await cancelRegistration(event.id);
                  setOptionsOpen(false);
                  await Promise.all([refresh(), chats.refresh()]);
                })
              }
            >
              {action.busy
                ? "Please wait…"
                : status === "pending"
                  ? "Withdraw request"
                  : "Cancel registration"}
            </Button>
            <Button
              secondary
              disabled={action.busy}
              onPress={() => setOptionsOpen(false)}
            >
              Close
            </Button>
          </View>
        </View>
      </Modal>
    </View>
  );
}
const styles = StyleSheet.create({
  status: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    minHeight: 44,
  },
  statusText: {
    color: colors.forest,
    fontSize: 16,
    fontWeight: "600",
    flexShrink: 1,
    textAlign: "center",
  },
  statusButton: {
    minHeight: 50,
    backgroundColor: colors.pale,
    borderRadius: 14,
    padding: 14,
  },
  overlay: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  dialog: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 20,
    padding: 24,
    gap: 16,
    backgroundColor: colors.paper,
  },
  dialogTitle: { color: colors.ink, fontSize: 22, fontWeight: "600" },
});
