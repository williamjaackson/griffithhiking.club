import { router } from "expo-router";
import { SafetyLink } from "./content-report";
import { Popup as Modal } from "./popup";
import { ChatPreference } from "./chat-profile";
import { NotificationSetting } from "./push-notifications";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useClub } from "../data/club-provider";
import { Body, Button, Icon, Section } from "./ui";
import { ErrorText, useAction } from "./forms";
import { colors } from "../theme";
export function AccountActions({ disabled = false }: { disabled?: boolean }) {
  const { member, signOut, deleteAccount } = useClub();
  const [deleting, setDeleting] = useState(false);
  const action = useAction(),
    deletion = useAction();
  return (
    <>
      <ChatPreference disabled={disabled || action.busy} />
      <NotificationSetting disabled={disabled || action.busy} />
      <SafetyLink onPress={() => router.push("/safety")} />
      {member?.isOfficer && (
        <Button secondary onPress={() => router.push("/admin/moderation")}>
          Review content
        </Button>
      )}
      <Section>
        <ErrorText message={action.error} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          accessibilityState={{ disabled: disabled || action.busy }}
          disabled={disabled || action.busy}
          onPress={() => void action.run(signOut)}
          style={({ pressed }) => [
            styles.signOut,
            (pressed || disabled || action.busy) && { opacity: 0.55 },
          ]}
        >
          <Icon name="log-out-outline" size={21} color={colors.forest} />
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
      </Section>
      <Section>
        <Button
          destructive
          disabled={disabled || action.busy}
          onPress={() => setDeleting(true)}
        >
          Delete my account
        </Button>
      </Section>
      <Modal
        transparent
        visible={deleting}
        onRequestClose={() => {
          if (!deletion.busy) setDeleting(false);
        }}
      >
        <View style={styles.overlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close popup"
            accessibilityState={{ disabled: deletion.busy }}
            disabled={deletion.busy}
            onPress={() => setDeleting(false)}
          />
          <View style={styles.dialog} accessibilityViewIsModal>
            <Text accessibilityRole="header" style={styles.dialogTitle}>
              Are you sure?
            </Text>
            <Body>
              This permanently deletes your club account and membership.
            </Body>
            <ErrorText message={deletion.error} />
            <Button
              destructive
              disabled={deletion.busy}
              onPress={() => void deletion.run(deleteAccount)}
            >
              {deletion.busy ? "Deleting…" : "Delete account"}
            </Button>
            <Button
              secondary
              disabled={deletion.busy}
              onPress={() => setDeleting(false)}
            >
              Cancel
            </Button>
          </View>
        </View>
      </Modal>
    </>
  );
}
const styles = StyleSheet.create({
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
  dialogTitle: { fontSize: 24, fontWeight: "600", color: colors.ink },
  signOut: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    alignSelf: "center",
    paddingHorizontal: 12,
  },
  signOutText: { color: colors.forest, fontSize: 15, fontWeight: "600" },
});
