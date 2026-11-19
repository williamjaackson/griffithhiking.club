import { NothingHere } from "../../components/nothing-here";
import { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { database } from "../../data/supabase";
import { openDirectChat } from "../../data/chats";
import type { ChatPerson } from "../../domain/chat";
import { MemberAvatar } from "../../components/member-avatar";
import { openMemberProfile } from "../../components/member-profile-link";
import { EmptyState, Icon } from "../../components/ui";
import { ErrorText, useAction } from "../../components/forms";
import { colors } from "../../theme";
export default function ChatPeople() {
  const { channel, message } = useLocalSearchParams<{
    channel?: string;
    message?: string;
  }>();
  return (
    <PeopleList
      key={`${channel}:${message}`}
      channel={channel}
      message={message}
    />
  );
}
function PeopleList({
  channel,
  message,
}: {
  channel?: string;
  message?: string;
}) {
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<ChatPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const loadingMore = useRef(false);
  const action = useAction();
  const load = useCallback(
    async (after?: ChatPerson) => {
      const request = after ? generation.current : ++generation.current;
      const cursor = after
        ? { after_name: after.name, after_id: after.id }
        : {};
      const result = message
        ? await database().rpc("chat_message_readers", { message, ...cursor })
        : channel
          ? await database().rpc("chat_members", {
              channel,
              search_query: search,
              ...cursor,
            })
          : await database().rpc("chat_people", {
              search_query: search,
              ...cursor,
            });
      if (request !== generation.current) return;
      setLoading(false);
      if (result.error) {
        setError(
          result.error.code === "42501"
            ? "This list is unavailable."
            : "Couldn’t load members. Pull down to try again.",
        );
        if (result.error.code === "42501") setRows([]);
        return;
      }
      setError(null);
      setMore(result.data.length === 50);
      setRows((old) =>
        after
          ? [
              ...old,
              ...result.data.filter(
                (person) => !old.some((previous) => previous.id === person.id),
              ),
            ]
          : result.data,
      );
    },
    [channel, message, search],
  );
  useFocusEffect(
    useCallback(() => {
      const timeout = setTimeout(() => void load(), search ? 200 : 0);
      return () => {
        clearTimeout(timeout);
        generation.current++;
      };
    }, [load, search]),
  );
  const newChat = !channel && !message;
  return (
    <>
      <Stack.Screen
        options={{
          title: message ? "Read by" : channel ? "Members" : "New message",
        }}
      />
      <FlatList
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 24 },
        ]}
        data={rows}
        keyExtractor={(person) => person.id}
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
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            {!message && (
              <View style={styles.search}>
                <Icon name="search-outline" size={19} color={colors.muted} />
                <TextInput
                  accessibilityLabel="Search members"
                  placeholder="Search members"
                  placeholderTextColor={colors.muted}
                  value={search}
                  onChangeText={(value) => {
                    generation.current++;
                    setRows([]);
                    setMore(false);
                    setLoading(true);
                    setSearch(value);
                  }}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={120}
                  style={styles.input}
                />
              </View>
            )}
            <ErrorText message={error || action.error} />
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={colors.olive} />
          ) : message ? (
            <EmptyState title="Not read yet" />
          ) : (
            <NothingHere />
          )
        }
        onEndReached={() => {
          if (!more || loadingMore.current || !rows.length) return;
          loadingMore.current = true;
          void load(rows.at(-1)).finally(() => {
            loadingMore.current = false;
          });
        }}
        onEndReachedThreshold={0.4}
        renderItem={({ item }) => (
          <Pressable
            disabled={action.busy}
            accessibilityRole="button"
            accessibilityLabel={
              newChat ? `Message ${item.name}` : `View ${item.name}’s profile`
            }
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
            onPress={() =>
              newChat
                ? void action.run(() => openDirectChat(item.id))
                : openMemberProfile(item)
            }
          >
            <MemberAvatar member={item} size={48} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.name}>{item.name}</Text>
              {item.readAt && (
                <Text style={styles.time}>
                  {new Date(item.readAt).toLocaleString("en-AU", {
                    day: "numeric",
                    month: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </Text>
              )}
            </View>
            <Icon
              name={newChat ? "chatbubble-outline" : "chevron-forward"}
              size={18}
              color={colors.olive}
            />
          </Pressable>
        )}
      />
    </>
  );
}
const styles = StyleSheet.create({
  content: {
    width: "100%",
    maxWidth: 600,
    alignSelf: "center",
    paddingHorizontal: 24,
    paddingTop: 8,
  },
  search: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: colors.card,
    marginBottom: 12,
  },
  input: { flex: 1, minHeight: 48, fontSize: 16, color: colors.ink },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  name: { color: colors.forest, fontSize: 16, fontWeight: "600" },
  time: { fontSize: 12, color: colors.muted },
});
