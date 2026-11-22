import { chatSections } from "../../domain/chat-list";
import { NothingHere } from "../../components/nothing-here";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useChats } from "../../data/chats";
import { chatPreview, type ChatChannel } from "../../domain/chat";
import { MemberAvatar } from "../../components/member-avatar";
import { Icon } from "../../components/ui";
import { ErrorText } from "../../components/forms";
import { colors } from "../../theme";
export default function Chats() {
  const { channels, loading, error, refresh } = useChats();
  const [search, setSearch] = useState("");
  const [oldOpen, setOldOpen] = useState(false);
  const sections = chatSections(channels, search);
  const expanded = oldOpen || Boolean(search.trim());
  const rows: ({ kind: "chat"; channel: ChatChannel } | { kind: "old" })[] = [
    ...sections.active.map((channel) => ({ kind: "chat" as const, channel })),
    ...(sections.old.length ? [{ kind: "old" as const }] : []),
    ...(expanded
      ? sections.old.map((channel) => ({ kind: "chat" as const, channel }))
      : []),
  ];
  const oldUnread = sections.old.reduce(
    (total, chat) => total + chat.unread,
    0,
  );
  const [refreshing, setRefreshing] = useState(false);
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );
  return (
    <FlatList
      style={styles.page}
      contentContainerStyle={styles.content}
      data={rows}
      keyExtractor={(row) =>
        row.kind === "old" ? "old-chats" : row.channel.id
      }
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.olive}
          onRefresh={() => {
            setRefreshing(true);
            void refresh().finally(() => setRefreshing(false));
          }}
        />
      }
      ListHeaderComponent={
        <View style={styles.top}>
          <View style={styles.searchRow}>
            <View style={styles.search}>
              <Icon name="search-outline" size={19} color={colors.muted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                accessibilityLabel="Search chats"
                placeholder="Search"
                placeholderTextColor={colors.muted}
                style={styles.input}
                clearButtonMode="while-editing"
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New message"
              onPress={() => router.push("/chat/people")}
              style={styles.compose}
            >
              <Icon name="create-outline" size={25} color={colors.forest} />
            </Pressable>
          </View>
          <ErrorText message={error} />
        </View>
      }
      ListEmptyComponent={
        loading ? <ActivityIndicator color={colors.olive} /> : <NothingHere />
      }
      renderItem={({ item }) =>
        item.kind === "chat" ? (
          <ChatRow channel={item.channel} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Old chats, ${sections.old.length}${oldUnread ? `, ${oldUnread} unread` : ""}`}
            accessibilityState={{ expanded }}
            onPress={() => setOldOpen((value) => !value)}
            style={styles.oldHeading}
          >
            <Icon name="archive-outline" size={20} color={colors.muted} />
            <Text style={styles.oldLabel}>Old chats</Text>
            <Text style={styles.date}>{sections.old.length}</Text>
            {oldUnread > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>
                  {oldUnread > 99 ? "99+" : oldUnread}
                </Text>
              </View>
            )}
            <Icon
              name={expanded ? "chevron-up" : "chevron-down"}
              size={18}
              color={colors.muted}
            />
          </Pressable>
        )
      }
    />
  );
}
function ChatRow({ channel }: { channel: ChatChannel }) {
  const pinned = channel.kind === "announcements";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${channel.title}${channel.unread ? `, ${channel.unread} unread` : ""}`}
      onPress={() =>
        router.push({ pathname: "/chat/[id]", params: { id: channel.id } })
      }
      onLongPress={() =>
        router.push({
          pathname: "/chat/settings",
          params: { channel: channel.id },
        })
      }
      accessibilityHint="Long press for chat settings"
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.65 }]}
    >
      {channel.peer ? (
        <MemberAvatar member={channel.peer} size={52} />
      ) : channel.imageUrl ? (
        <Image source={{ uri: channel.imageUrl }} style={styles.picture} />
      ) : (
        <View style={[styles.picture, styles.symbol]}>
          <Icon
            name={pinned ? "megaphone-outline" : "footsteps-outline"}
            size={25}
            color={colors.forest}
          />
        </View>
      )}
      <View style={styles.texts}>
        <View style={styles.line}>
          <Text
            numberOfLines={1}
            style={[styles.name, channel.unread > 0 && { fontWeight: "700" }]}
          >
            {channel.title}
          </Text>
          <Text style={styles.date}>
            {new Date(channel.updatedAt).toLocaleDateString("en-AU", {
              day: "numeric",
              month: "short",
            })}
          </Text>
        </View>
        <View style={styles.line}>
          <Text numberOfLines={1} style={styles.preview}>
            {chatPreview(channel)}
          </Text>
          {channel.unread > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>
                {channel.unread > 99 ? "99+" : channel.unread}
              </Text>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}
const styles = StyleSheet.create({
  oldHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 22,
  },
  oldLabel: { flex: 1, fontSize: 15, fontWeight: "600", color: colors.muted },
  page: { flex: 1, backgroundColor: colors.paper },
  content: {
    width: "100%",
    maxWidth: 600,
    alignSelf: "center",
    paddingHorizontal: 22,
    paddingBottom: 24,
  },
  top: { gap: 14, paddingBottom: 20 },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  compose: { padding: 12, marginRight: -10 },
  search: {
    flex: 1,
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    backgroundColor: colors.card,
    borderRadius: 12,
    paddingHorizontal: 14,
  },
  input: { flex: 1, minHeight: 46, color: colors.ink, fontSize: 16 },
  row: {
    flexDirection: "row",
    gap: 13,
    alignItems: "center",
    paddingVertical: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },

  picture: { width: 52, height: 52, borderRadius: 16 },
  symbol: {
    backgroundColor: colors.sand,
    alignItems: "center",
    justifyContent: "center",
  },
  texts: { flex: 1, gap: 7 },
  line: { flexDirection: "row", gap: 8, alignItems: "center" },
  name: { flex: 1, fontSize: 16, fontWeight: "600", color: colors.forest },
  date: { fontSize: 11, color: colors.muted },
  preview: { flex: 1, fontSize: 14, color: colors.muted },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: colors.olive,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: colors.card, fontSize: 11, fontWeight: "700" },
});
