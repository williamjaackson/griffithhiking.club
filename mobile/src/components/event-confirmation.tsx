import { Popup as Modal } from "./popup";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Body, Button } from "./ui";
import { ErrorText } from "./forms";
import { colors } from "../theme";
export function EventConfirmation({
  visible,
  title,
  message,
  confirmLabel,
  busy,
  error,
  destructive = false,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  busy: boolean;
  error: string | null;
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <Modal transparent visible={visible} onRequestClose={close}>
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityRole="button"
          accessibilityLabel="Close popup"
          disabled={busy}
          onPress={close}
        />
        <View
          style={styles.dialog}
          accessibilityViewIsModal
          onAccessibilityEscape={close}
        >
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          <Body>{message}</Body>
          <ErrorText message={error} />
          <Button destructive={destructive} disabled={busy} onPress={onConfirm}>
            {busy ? "Please wait…" : confirmLabel}
          </Button>
          <Button secondary disabled={busy} onPress={close}>
            Back
          </Button>
        </View>
      </View>
    </Modal>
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
  title: { fontSize: 24, fontWeight: "600", color: colors.ink },
});
