import { EventConfirmation } from "../../components/event-confirmation";
import { ChatNotifications } from "../../components/chat-notifications";
import { PinIcon } from "../../components/pin-icon";
import { useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useChatHistory, useChats } from "../../data/chats";
import { useClub } from "../../data/club-provider";
import { database } from "../../data/supabase";
import { MemberAvatar } from "../../components/member-avatar";
import { openMemberProfile } from "../../components/member-profile-link";
import { ErrorText, useAction } from "../../components/forms";
import { Icon } from "../../components/ui";
import { colors } from "../../theme";

export default function ChatSettings() {
  const { channel: id } = useLocalSearchParams<{ channel: string }>();
  const history = useChatHistory(id);
  const chats = useChats();
  const { member } = useClub();
  const channel = history.data?.channel;
  const action = useAction();
  const [refreshing, setRefreshing] = useState(false);
  const [confirmation, setConfirmation] = useState<"lock" | "hide" | null>(
    null,
  );
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      contentContainerStyle={[
        styles.page,
        { paddingBottom: insets.bottom + 24 },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.olive}
          onRefresh={() => {
            setRefreshing(true);
            action.clearError();
            void Promise.all([history.refresh(), chats.refresh()]).finally(() =>
              setRefreshing(false),
            );
          }}
        />
      }
    >
      {!channel && !history.error && <ActivityIndicator color={colors.olive} />}
      {channel && (
        <>
          <View style={styles.identity}>
            {channel.peer ? (
              <Pressable
                accessibilityLabel="View profile"
                onPress={() => openMemberProfile(channel.peer!)}
              >
                <MemberAvatar member={channel.peer} size={84} />
              </Pressable>
            ) : channel.imageUrl ? (
              <Image
                source={{ uri: channel.imageUrl }}
                style={styles.picture}
              />
            ) : (
              <View style={[styles.picture, styles.symbol]}>
                <Icon
                  name={
                    channel.kind === "announcements"
                      ? "megaphone-outline"
                      : "footsteps-outline"
                  }
                  size={35}
                  color={colors.forest}
                />
              </View>
            )}
            <Text style={styles.title}>{channel.title}</Text>
          </View>
          <View style={styles.group}>
            <SettingsLink
              label="Search messages"
              icon="search-outline"
              onPress={() =>
                router.push({
                  pathname: "/chat/search",
                  params: { channel: id },
                })
              }
            />
            {Boolean(history.data?.pinned?.length) && (
              <SettingsLink
                label="Pinned messages"
                icon="pin-outline"
                onPress={() =>
                  router.push({
                    pathname: "/chat/pins",
                    params: { channel: id },
                  })
                }
              />
            )}
            {(channel.kind !== "announcements" || member?.isOfficer) && (
              <SettingsLink
                label="Members"
                icon="people-outline"
                onPress={() =>
                  router.push({
                    pathname: "/chat/people",
                    params: { channel: id },
                  })
                }
              />
            )}
            {channel.eventId && (
              <SettingsLink
                label="View event"
                icon="calendar-outline"
                onPress={() =>
                  router.push({
                    pathname: "/events/[id]",
                    params: { id: channel.eventId! },
                  })
                }
              />
            )}
            {channel.kind !== "announcements" && (
              <ChatNotifications
                channel={channel}
                busy={action.busy}
                onChange={async (mode) => {
                  await action.run(async () => {
                    const { error } = await database().rpc(
                      "chat_notifications",
                      { channel: id, mode },
                    );
                    if (error) throw error;
                    await Promise.all([history.refresh(), chats.refresh()]);
                  });
                }}
              />
            )}
            {channel.canLock && (
              <SettingsLink
                label={channel.locked ? "Unlock chat" : "Lock chat"}
                icon={
                  channel.locked ? "lock-open-outline" : "lock-closed-outline"
                }
                onPress={() => {
                  action.clearError();
                  setConfirmation("lock");
                }}
              />
            )}
            {channel.kind === "dm" && (
              <SettingsLink
                label="Hide chat"
                icon="exit-outline"
                onPress={() => {
                  action.clearError();
                  setConfirmation("hide");
                }}
              />
            )}
          </View>
        </>
      )}
      <ErrorText
        message={history.error || (!confirmation ? action.error : null)}
      />
      <EventConfirmation
        visible={Boolean(confirmation)}
        title={
          confirmation === "hide"
            ? "Hide chat?"
            : channel?.locked
              ? "Unlock chat?"
              : "Lock chat?"
        }
        message={
          confirmation === "hide"
            ? "This hides the conversation from your list. Opening it again or receiving a new message brings it back."
            : channel?.locked
              ? "Members can send messages again."
              : "The conversation becomes read-only and moves to Old chats."
        }
        confirmLabel={
          confirmation === "hide"
            ? "Hide chat"
            : channel?.locked
              ? "Unlock"
              : "Lock"
        }
        busy={action.busy}
        error={action.error}
        onClose={() => setConfirmation(null)}
        onConfirm={() =>
          void action.run(async () => {
            if (confirmation === "hide") {
              const { error } = await database().rpc("chat_hide", {
                channel: id,
              });
              if (error) throw error;
              await chats.refresh();
              setConfirmation(null);
              router.dismissTo("/chats");
            } else {
              const { error } = await database().rpc("chat_lock", {
                channel: id,
                locked: !channel?.locked,
              });
              if (error) throw error;
              await Promise.all([history.refresh(), chats.refresh()]);
              setConfirmation(null);
            }
          })
        }
      />
    </ScrollView>
  );
}
function SettingsLink({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon:
    | "search-outline"
    | "people-outline"
    | "calendar-outline"
    | "pin-outline"
    | "lock-closed-outline"
    | "lock-open-outline"
    | "exit-outline";
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
    >
      {icon === "pin-outline" ? (
        <PinIcon size={22} color={colors.olive} />
      ) : (
        <Icon name={icon} size={22} color={colors.olive} />
      )}
      <Text style={styles.label}>{label}</Text>
      <Icon name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}
const styles = StyleSheet.create({
  page: {
    padding: 22,
    gap: 24,
    width: "100%",
    maxWidth: 600,
    alignSelf: "center",
  },
  identity: { alignItems: "center", gap: 16, paddingVertical: 20 },
  picture: { width: 84, height: 84, borderRadius: 24 },
  symbol: {
    backgroundColor: colors.sand,
    justifyContent: "center",
    alignItems: "center",
  },
  title: {
    color: colors.forest,
    fontSize: 23,
    fontWeight: "600",
    textAlign: "center",
  },
  group: {
    backgroundColor: colors.card,
    borderRadius: 18,
    paddingHorizontal: 18,
  },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 14 },
  label: { flex: 1, color: colors.ink, fontSize: 16 },
});
