import { jumpToChatMessage } from "../../data/chats";
import { useCallback, useRef, useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { database } from "../../data/supabase";
import type { ChatMessage } from "../../domain/chat";
import { MemberAvatar } from "../../components/member-avatar";
import { openMemberProfile } from "../../components/member-profile-link";
import { NothingHere } from "../../components/nothing-here";
import { ErrorText } from "../../components/forms";
import { Icon } from "../../components/ui";
import { colors } from "../../theme";
export default function ChatSearch() {
  const { channel } = useLocalSearchParams<{ channel: string }>();
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const generation = useRef(0),
    loadingMore = useRef(false);
  const insets = useSafeAreaInsets();
  const load = useCallback(
    async (before?: number) => {
      const request = before ? generation.current : ++generation.current;
      const result = await database().rpc("chat_search", {
        channel,
        search_query: query,
        before_seq: before,
      });
      if (request !== generation.current) return;
      if (result.error) {
        setRows([]);
        setError(result.error.message);
        return;
      }
      setError(null);
      setMore(result.data.length === 50);
      setRows((previous) =>
        before
          ? [
              ...previous,
              ...result.data.filter(
                (row) => !previous.some((old) => old.id === row.id),
              ),
            ]
          : result.data,
      );
    },
    [channel, query],
  );
  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => void load(), 250);
      return () => {
        clearTimeout(timer);
        generation.current++;
      };
    }, [load]),
  );
  return (
    <FlatList
      data={rows}
      keyExtractor={(message) => message.id}
      style={{ flex: 1 }}
      contentContainerStyle={{
        padding: 22,
        paddingBottom: insets.bottom + 24,
        width: "100%",
        maxWidth: 650,
        alignSelf: "center",
      }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.olive}
          onRefresh={() => {
            setRefreshing(true);
            void load().finally(() => setRefreshing(false));
          }}
        />
      }
      onEndReached={() => {
        if (!more || loadingMore.current) return;
        loadingMore.current = true;
        void load(rows.at(-1)?.seq).finally(() => {
          loadingMore.current = false;
        });
      }}
      ListHeaderComponent={
        <View style={{ gap: 18, paddingBottom: 16 }}>
          <View style={styles.search}>
            <Icon name="search-outline" size={20} color={colors.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search messages"
              accessibilityLabel="Search messages"
              placeholderTextColor={colors.muted}
              maxLength={120}
              style={{
                flex: 1,
                minHeight: 48,
                fontSize: 16,
                color: colors.ink,
              }}
            />
          </View>
          <ErrorText message={error} />
        </View>
      }
      ListEmptyComponent={
        query.trim().length >= 2 && !error ? <NothingHere /> : undefined
      }
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Jump to message"
          onPress={() => jumpToChatMessage(channel, item.id)}
          style={({ pressed }) => [styles.result, pressed && { opacity: 0.65 }]}
        >
          <Pressable
            style={styles.author}
            onPress={() => item.author && openMemberProfile(item.author)}
          >
            {item.author && <MemberAvatar member={item.author} size={32} />}
            <Text style={styles.name}>
              {item.author?.name ?? "Deleted member"}
            </Text>
            <Text style={styles.time}>
              {new Date(item.createdAt).toLocaleDateString("en-AU", {
                day: "numeric",
                month: "short",
              })}
            </Text>
          </Pressable>
          <Text style={styles.body}>{item.body}</Text>
        </Pressable>
      )}
    />
  );
}
const styles = StyleSheet.create({
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.card,
    borderRadius: 12,
    paddingHorizontal: 14,
  },
  result: {
    paddingVertical: 18,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  author: { flexDirection: "row", alignItems: "center", gap: 9 },
  name: { flex: 1, color: colors.olive, fontSize: 13, fontWeight: "600" },
  time: { fontSize: 11, color: colors.muted },
  body: { color: colors.ink, fontSize: 16, lineHeight: 23 },
});
