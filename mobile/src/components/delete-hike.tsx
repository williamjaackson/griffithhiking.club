import { Popup as Modal } from "./popup";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { deleteEvent } from "../data/events";
import type { ClubEvent } from "../domain/club";
import { colors } from "../theme";
import { ErrorText, useAction } from "./forms";
import { Body, Button } from "./ui";

export function DeleteHike({
  event,
  disabled,
}: {
  event: ClubEvent;
  disabled: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const action = useAction();
  const close = () => {
    if (!action.busy) setConfirming(false);
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: disabled || action.busy }}
        disabled={disabled || action.busy}
        onPress={() => setConfirming(true)}
        style={({ pressed }) => [
          styles.link,
          (pressed || disabled || action.busy) && { opacity: 0.55 },
        ]}
      >
        <Text style={styles.linkText}>Delete event</Text>
      </Pressable>
      <Modal transparent visible={confirming} onRequestClose={close}>
        <View style={styles.overlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close popup"
            accessibilityState={{ disabled: action.busy }}
            disabled={action.busy}
            onPress={close}
          />
          <View style={styles.dialog} accessibilityViewIsModal>
            <Text accessibilityRole="header" style={styles.title}>
              Delete event?
            </Text>
            <Body>
              This permanently deletes “{event.title}” and its registrations.
            </Body>
            <ErrorText message={action.error} />
            <Button
              destructive
              disabled={action.busy}
              onPress={() =>
                void action.run(async () => {
                  await deleteEvent(event);
                  setConfirming(false);
                  router.dismissTo("/");
                })
              }
            >
              {action.busy ? "Deleting…" : "Delete event"}
            </Button>
            <Button secondary disabled={action.busy} onPress={close}>
              Cancel
            </Button>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  link: {
    minHeight: 44,
    alignSelf: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  linkText: { color: "#a8382c", fontSize: 15, fontWeight: "600" },
  overlay: {
    flex: 1,
    backgroundColor: colors.scrim,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  dialog: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: colors.paper,
    borderRadius: 20,
    padding: 24,
    gap: 16,
  },
  title: { fontSize: 24, fontWeight: "600", color: colors.ink },
});
