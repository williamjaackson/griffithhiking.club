import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ChatChannel, ChatNotificationMode } from "../domain/chat";
import { Popup } from "./popup";
import { Icon } from "./ui";
import { colors } from "../theme";
const labels: Record<ChatNotificationMode, string> = {
  all: "All messages",
  mentions: "Mentions only",
  muted: "Muted",
};
export function ChatNotifications({
  channel,
  busy,
  onChange,
}: {
  channel: ChatChannel;
  busy: boolean;
  onChange: (mode: ChatNotificationMode) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const selected =
    channel.notificationMode ?? (channel.muted ? "muted" : "all");
  const modes: ChatNotificationMode[] =
    channel.kind === "dm" ? ["all", "muted"] : ["all", "mentions", "muted"];
  return (
    <>
      <Pressable
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel={`Notifications, ${labels[selected]}`}
        onPress={() => setOpen(true)}
      >
        <Icon name="notifications-outline" size={22} color={colors.olive} />
        <Text style={styles.label}>Notifications</Text>
        <Text style={styles.value}>{labels[selected]}</Text>
        <Icon name="chevron-down" size={16} color={colors.muted} />
      </Pressable>
      <Popup visible={open} transparent onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <Pressable
            accessibilityLabel="Close notification settings"
            style={StyleSheet.absoluteFill}
            onPress={() => setOpen(false)}
          />
          <View
            style={[
              styles.panel,
              { paddingBottom: Math.max(24, insets.bottom + 12) },
            ]}
            accessibilityViewIsModal
          >
            <View style={styles.heading}>
              <Text style={styles.title}>Notifications</Text>
              <Pressable
                hitSlop={12}
                onPress={() => setOpen(false)}
                accessibilityLabel="Close"
              >
                <Icon name="close" size={24} color={colors.forest} />
              </Pressable>
            </View>
            {modes.map((mode) => (
              <Pressable
                key={mode}
                accessibilityRole="radio"
                accessibilityState={{
                  checked: selected === mode,
                  disabled: busy,
                }}
                disabled={busy}
                style={styles.option}
                onPress={() => void onChange(mode).then(() => setOpen(false))}
              >
                <Text style={styles.label}>{labels[mode]}</Text>
                {mode === selected && (
                  <Icon name="checkmark" size={23} color={colors.olive} />
                )}
              </Pressable>
            ))}
          </View>
        </View>
      </Popup>
    </>
  );
}
const styles = StyleSheet.create({
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 10 },
  label: { flex: 1, color: colors.ink, fontSize: 16 },
  value: { color: colors.muted, fontSize: 13 },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15,25,16,0.32)",
    justifyContent: "flex-end",
  },
  panel: {
    backgroundColor: colors.paper,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    gap: 8,
  },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 12,
  },
  title: { fontSize: 19, fontWeight: "600", color: colors.forest },
  option: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
});
