import { PinIcon } from "../../components/pin-icon";
import { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useChats, jumpToChatMessage } from "../../data/chats";
import { database } from "../../data/supabase";
import type { ChatMessage } from "../../domain/chat";
import { ChatPhoto } from "../../components/chat-photo";
import { MemberAvatar } from "../../components/member-avatar";
import { openMemberProfile } from "../../components/member-profile-link";
import { NothingHere } from "../../components/nothing-here";
import { ErrorText, useAction } from "../../components/forms";
import { colors } from "../../theme";
export default function PinnedMessages() {
  const { channel } = useLocalSearchParams<{ channel: string }>();
  return <PinnedMessagesBody key={channel} channel={channel} />;
}
function PinnedMessagesBody({ channel }: { channel: string }) {
  const chats = useChats();
  const canPin = chats.channels.find((chat) => chat.id === channel)?.canPin;
  const [rows, setRows] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const action = useAction();
  const insets = useSafeAreaInsets();
  const generation = useRef(0);
  const load = useCallback(async () => {
    const request = ++generation.current;
    const result = await database().rpc("chat_pinned", { channel });
    if (request !== generation.current) return;
    setLoading(false);
    if (result.error) {
      if (result.error.code === "42501") setRows([]);
      setError(result.error.message);
    } else {
      setRows(result.data);
      setError(null);
    }
  }, [channel]);
  useFocusEffect(
    useCallback(() => {
      void chats.revision;
      void load();
      return () => {
        generation.current++;
      };
    }, [load, chats.revision]),
  );
  return (
    <>
      <FlatList
        data={rows}
        keyExtractor={(message) => message.id}
        contentContainerStyle={{
          padding: 22,
          paddingBottom: insets.bottom + 24,
          gap: 14,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.olive}
            onRefresh={() => {
              setRefreshing(true);
              action.clearError();
              void Promise.all([load(), chats.refresh()]).finally(() =>
                setRefreshing(false),
              );
            }}
          />
        }
        ListHeaderComponent={<ErrorText message={error || action.error} />}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={colors.olive} />
          ) : !error ? (
            <NothingHere />
          ) : undefined
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Jump to message"
            onPress={() => jumpToChatMessage(channel, item.id)}
            style={({ pressed }) => [
              styles.message,
              pressed && { opacity: 0.65 },
            ]}
          >
            <View style={styles.heading}>
              <Pressable
                style={styles.author}
                onPress={() => item.author && openMemberProfile(item.author)}
              >
                {item.author && <MemberAvatar member={item.author} size={32} />}
                <Text style={styles.name}>
                  {item.author?.name ?? "Deleted member"}
                </Text>
              </Pressable>
              {canPin && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Unpin message"
                  disabled={action.busy}
                  hitSlop={10}
                  onPress={() =>
                    void action.run(async () => {
                      const { error } = await database().rpc("chat_pin", {
                        message: item.id,
                        pinned: false,
                      });
                      if (error) throw error;
                      await Promise.all([load(), chats.refresh()]);
                    })
                  }
                >
                  <PinIcon size={22} color={colors.olive} />
                </Pressable>
              )}
            </View>
            {item.photos?.map((image) => (
              <View key={image.id} pointerEvents="none">
                <ChatPhoto
                  photo={image}
                  onOpen={() => jumpToChatMessage(channel, item.id)}
                />
              </View>
            ))}
            {!!item.body && (
              <Text style={{ color: colors.ink, fontSize: 16, lineHeight: 23 }}>
                {item.body}
              </Text>
            )}
            <Text style={styles.date}>
              {new Date(item.createdAt).toLocaleDateString("en-AU", {
                day: "numeric",
                month: "short",
              })}
            </Text>
          </Pressable>
        )}
      />
    </>
  );
}
const styles = StyleSheet.create({
  message: {
    padding: 18,
    gap: 12,
    backgroundColor: colors.card,
    borderRadius: 16,
  },
  heading: { flexDirection: "row", alignItems: "center", gap: 12 },
  author: { flex: 1, flexDirection: "row", alignItems: "center", gap: 9 },
  name: { flex: 1, color: colors.forest, fontSize: 14, fontWeight: "600" },
  date: { alignSelf: "flex-end", fontSize: 11, color: colors.muted },
});
