import { useRef, useState } from "react";
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { Button } from "./ui";
import { colors } from "../theme";

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        {...props}
        accessibilityState={{
          ...props.accessibilityState,
          disabled: props.editable === false,
        }}
        style={[
          styles.input,
          props.multiline && styles.multiline,
          props.editable === false && styles.disabledInput,
          props.style,
        ]}
      />
    </View>
  );
}

export function ErrorText({ message }: { message: string | null }) {
  return message ? (
    <Text accessibilityRole="alert" style={styles.error}>
      {message}
    </Text>
  ) : null;
}

export function useAction() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(
        cause && typeof cause === "object" && "message" in cause
          ? String(cause.message)
          : "Something went wrong. Please try again.",
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run, clearError: () => setError(null) };
}

export function SaveButton({
  busy,
  onPress,
  title = "Save changes",
}: {
  busy: boolean;
  onPress: () => void;
  title?: string;
}) {
  return (
    <Button disabled={busy} onPress={onPress}>
      {busy ? "Please wait…" : title}
    </Button>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: "600", color: colors.ink },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 14,
    color: colors.ink,
    fontSize: 16,
  },
  disabledInput: { backgroundColor: colors.pale, color: colors.muted },
  multiline: { minHeight: 120, textAlignVertical: "top" },
  error: { color: "#a8382c", fontSize: 14, lineHeight: 21 },
});
