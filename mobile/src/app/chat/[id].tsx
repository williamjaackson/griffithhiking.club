import { ReportDialog } from "../../components/content-report";
import { ChatAttachments } from "../../components/chat-attachments";
import { PinIcon } from "../../components/pin-icon";
import { ChatPhoto, PhotoViewer } from "../../components/chat-photo";
import { ChatMessageText } from "../../components/chat-message-text";
import { pickPhotos } from "../../data/photos";
import { photoFiles } from "../../data/photo-files";
import {
  mentionedPeople,
  mentionsEveryone,
  mentionQuery,
  insertMention,
} from "../../domain/chat-mentions";
import type { PendingPhoto, Photo } from "../../domain/photos";
import type { MemberSummary } from "../../domain/club";
import { impactAsync, ImpactFeedbackStyle } from "expo-haptics";
import { Popup as Modal } from "../../components/popup";
import { SwipeReply } from "../../components/swipe-reply";
import {
  chatOutbox,
  useOutbox,
  readChatDraft,
  writeChatDraft,
} from "../../data/chat-store";
import {
  KeyboardAvoidingView,
  useReanimatedKeyboardAnimation,
} from "react-native-keyboard-controller";
import { useHeaderHeight } from "expo-router/react-navigation";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { NothingHere } from "../../components/nothing-here";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  router,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { randomUUID } from "expo-crypto";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { jumpToChatMessage, useChatHistory, useChats } from "../../data/chats";
import { useClub } from "../../data/club-provider";
import { database } from "../../data/supabase";
import { chatReactions, type ChatMessage } from "../../domain/chat";
import { MemberAvatar } from "../../components/member-avatar";
import { openMemberProfile } from "../../components/member-profile-link";
import { Button, Icon } from "../../components/ui";
import { ErrorText, useAction } from "../../components/forms";
import { EventConfirmation } from "../../components/event-confirmation";
import { colors } from "../../theme";
export default function Conversation() {
  const { id, message, jump, latest } = useLocalSearchParams<{
    id: string;
    message?: string;
    jump?: string;
    latest?: string;
  }>();
  return (
    <ConversationBody
      key={`${id}:${message ?? ""}:${jump ?? ""}:${latest ?? ""}`}
      id={id}
      targetMessage={message}
      latest={latest === "1"}
    />
  );
}
function ConversationBody({
  id,
  targetMessage,
  latest,
}: {
  id: string;
  targetMessage?: string;
  latest: boolean;
}) {
  const { member } = useClub();
  const chats = useChats();
  const refreshChats = chats.refresh;
  const history = useChatHistory(id, targetMessage, !latest);
  const jumpTarget = targetMessage ?? history.unreadMessage;
  const channel = history.data?.channel;
  const outbox = useOutbox(member?.id, id);
  const serverMessages = history.data?.messages ?? [];
  const pendingRows: ChatMessage[] =
    member && !history.hasNewer
      ? outbox
          .filter(
            (entry) =>
              !serverMessages.some((message) => message.id === entry.id),
          )
          .map((entry) => ({
            id: entry.id,
            seq: 0,
            body: entry.body,
            author: member,
            createdAt: entry.createdAt,
            system: false,
            deleted: false,
            reactions: [],
            reply: entry.reply,
            photos: entry.photos,
            mentions: entry.mentions,
            mentionEveryone: entry.mentionEveryone,
            delivery: entry.state,
            deliveryError: entry.error,
          }))
      : [];
  const messages = [...pendingRows.reverse(), ...serverMessages];
  const [reply, setReply] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [mentions, setMentions] = useState<MemberSummary[]>([]);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [suggestions, setSuggestions] = useState<{
    query: string;
    people: MemberSummary[];
  }>({ query: "", people: [] });
  const [draftReady, setDraftReady] = useState(false);
  const [viewingPhoto, setViewingPhoto] = useState<Photo | null>(null);
  const photoAction = useAction();
  const mention =
    channel?.kind !== "dm" &&
    channel?.canPost &&
    !editing &&
    !mentions.some((person) =>
      text.slice(0, selection.start).endsWith(`@${person.name} `),
    )
      ? mentionQuery(text, selection.start)
      : null;
  const mentionSearch = mention?.query;
  const suggestEveryone = Boolean(
    mention && "everyone".startsWith(mention.query.toLowerCase()),
  );
  const mentionResults =
    mention && suggestions.query === mention.query ? suggestions.people : [];
  const mentionCount = mentionResults.length + (suggestEveryone ? 1 : 0);
  const memberId = member?.id;
  useEffect(() => {
    let alive = true;
    if (!memberId) return;
    void readChatDraft(memberId, id)
      .then((raw) => {
        if (!alive) return;
        if (raw) {
          const draft = JSON.parse(raw);
          setText(draft.text ?? "");
          setPhotos(draft.photos ?? []);
          setMentions(draft.mentions ?? []);
          setSelection({
            start: (draft.text ?? "").length,
            end: (draft.text ?? "").length,
          });
        }
        setDraftReady(true);
      })
      .catch(() => {
        if (alive) setDraftReady(true);
      });
    return () => {
      alive = false;
    };
  }, [memberId, id]);
  useEffect(() => {
    if (draftReady && memberId && !editing)
      void writeChatDraft(
        memberId,
        id,
        JSON.stringify({ text, photos, mentions }),
      ).catch(() => {});
  }, [draftReady, memberId, id, text, photos, mentions, editing]);
  useEffect(() => {
    let alive = true;
    if (mentionSearch === undefined) return;
    const timer = setTimeout(() => {
      void database()
        .rpc("chat_mention_people", {
          channel: id,
          search_query: mentionSearch,
        })
        .then(({ data }) => {
          if (alive)
            setSuggestions({ query: mentionSearch, people: data ?? [] });
        });
    }, 150);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id, mentionSearch]);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<ChatMessage | null>(null);
  const [reportTarget, setReportTarget] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ChatMessage | null>(null);
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  const [focused, setFocused] = useState(false);
  const [visibleSeq, setVisibleSeq] = useState(0);
  const sending = useAction(),
    action = useAction();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const afterMenuClose = useRef<(() => void) | null>(null);
  const list = useRef<FlatList<ChatMessage>>(null);
  const jumpPending = useRef(true);
  const jumpTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const [highlight, setHighlight] = useState<string | null>(
    targetMessage ?? null,
  );
  const [positioned, setPositioned] = useState(false);
  const jumped = positioned || (!history.opening && !jumpTarget);
  const positionMessage = () => {
    if (!jumpPending.current || !jumpTarget) return;
    const index = messages.findIndex((message) => message.id === jumpTarget);
    if (index >= 0)
      list.current?.scrollToIndex({
        index,
        viewPosition: 0.5,
        animated: false,
      });
  };
  useEffect(() => () => clearTimeout(jumpTimer.current), []);
  useEffect(() => {
    if (!jumped || !highlight) return;
    const timer = setTimeout(() => setHighlight(null), 3000);
    return () => clearTimeout(timer);
  }, [jumped, highlight]);
  const marked = useRef(0);
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const { progress } = useReanimatedKeyboardAnimation();
  const keyboardSafeArea = useAnimatedStyle(() => ({
    height: insets.bottom * (1 - progress.value),
  }));
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  useEffect(() => {
    const app = AppState.addEventListener("change", (state) =>
      setForeground(state === "active"),
    );
    return () => app.remove();
  }, []);
  const onVisible = useCallback(
    ({ viewableItems }: { viewableItems: { item: ChatMessage }[] }) => {
      if (
        jumpPending.current &&
        viewableItems.some((token) => token.item.id === jumpTarget)
      ) {
        jumpPending.current = false;
        setPositioned(true);
        clearTimeout(jumpTimer.current);
      }
      setVisibleSeq(
        Math.max(
          0,
          ...viewableItems
            .filter((token) => !token.item.delivery)
            .map((token) => token.item.seq),
        ),
      );
    },
    [jumpTarget],
  );
  useEffect(() => {
    if (
      !jumped ||
      !focused ||
      !foreground ||
      !visibleSeq ||
      !history.data ||
      visibleSeq <= Math.max(marked.current, history.data.lastRead)
    )
      return;
    let alive = true;
    const timer = setTimeout(() => {
      void database()
        .rpc("chat_mark_read", { channel: id, through_seq: visibleSeq })
        .then(({ error }) => {
          if (!error && alive) {
            marked.current = Math.max(marked.current, visibleSeq);
            void refreshChats();
          }
        });
    }, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [focused, foreground, visibleSeq, id, history.data, jumped, refreshChats]);
  const refresh = async () => {
    await Promise.all([history.refresh(), chats.refresh()]);
  };
  const send = () =>
    void sending.run(async () => {
      const body = text.trim();
      if ((!body && !photos.length && !editing?.photos?.length) || !member)
        return;
      if (editing) {
        const { error } = await database().rpc("chat_edit_message", {
          message: editing.id,
          message_body: body,
          expected_version: editing.editedAt ?? editing.createdAt,
        });
        if (error) throw error;
        setEditing(null);
        setText("");
        await refresh();
      } else {
        await chatOutbox.enqueue({
          id: randomUUID(),
          owner: member.id,
          channel: id,
          channelInfo: channel,
          body,
          photos,
          mentions:
            channel?.kind === "dm" ? [] : mentionedPeople(body, mentions),
          mentionEveryone: channel?.kind !== "dm" && mentionsEveryone(body),
          createdAt: new Date().toISOString(),
          reply: reply
            ? {
                id: reply.id,
                author: reply.author,
                body: reply.body,
                deleted: reply.deleted,
              }
            : null,
          attempts: 0,
          state: "pending",
        });
        await writeChatDraft(
          member.id,
          id,
          JSON.stringify({ text: "", photos: [], mentions: [] }),
        ).catch(() => {});
        setText("");
        setPhotos([]);
        setMentions([]);
        setReply(null);
        void chatOutbox.flush(member.id).then(() => refresh());
        if (history.hasNewer)
          router.setParams({
            message: undefined,
            jump: String(Date.now()),
            latest: "1",
          });
      }
      list.current?.scrollToOffset({ offset: 0, animated: true });
    });
  const react = (message: ChatMessage, emoji: string) =>
    void action.run(async () => {
      const { error } = await database().rpc("chat_react", {
        message: message.id,
        reaction: emoji,
        enabled: !message.reactions.some(
          (reaction) => reaction.emoji === emoji && reaction.mine,
        ),
      });
      if (error) throw error;
      setSelected(null);
      await refresh();
    });
  const readers = (message: ChatMessage) => {
    setSelected(null);
    router.push({ pathname: "/chat/people", params: { message: message.id } });
  };
  const settings = () =>
    router.push({ pathname: "/chat/settings", params: { channel: id } });
  const startReply = (message: ChatMessage) => {
    setReply(message);
    setEditing(null);
    if (selected) afterMenuClose.current = () => input.current?.focus();
    else input.current?.focus();
    setSelected(null);
  };
  return (
    <SafeAreaView style={styles.screen} edges={["left", "right"]}>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <Pressable
              onPress={settings}
              accessibilityRole="button"
              accessibilityLabel="Chat settings"
              style={styles.headerTitle}
            >
              {channel?.peer && (
                <MemberAvatar member={channel.peer} size={30} />
              )}
              <Text numberOfLines={1} style={styles.headerText}>
                {channel?.title ?? ""}
              </Text>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Chat settings"
              hitSlop={12}
              onPress={settings}
            >
              <Icon name="settings-outline" size={23} color={colors.forest} />
            </Pressable>
          ),
        }}
      />
      <KeyboardAvoidingView
        style={styles.screen}
        behavior="padding"
        keyboardVerticalOffset={headerHeight}
      >
        {channel?.eventId && (
          <Pressable
            style={styles.eventLink}
            accessibilityRole="button"
            onPress={() =>
              router.push({
                pathname: "/events/[id]",
                params: { id: channel.eventId! },
              })
            }
          >
            <Icon name="calendar-outline" size={16} color={colors.olive} />
            <Text style={styles.eventLinkText}>View event</Text>
            <Icon name="chevron-forward" size={14} color={colors.olive} />
          </Pressable>
        )}
        {Boolean(history.data?.pinned?.length) && (
          <Pressable
            style={styles.pinBanner}
            accessibilityRole="button"
            accessibilityLabel="Pinned messages"
            onPress={() =>
              router.push({ pathname: "/chat/pins", params: { channel: id } })
            }
          >
            <PinIcon size={18} color={colors.olive} />
            <Text numberOfLines={1} style={styles.pinText}>
              {history.data?.pinned?.[0].body || "Photo"}
            </Text>
            <Text style={styles.pinCount}>{history.data?.pinned?.length}</Text>
            <Icon name="chevron-forward" size={16} color={colors.olive} />
          </Pressable>
        )}
        {!history.data && !history.error ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.olive} />
          </View>
        ) : (
          <FlatList
            ref={list}
            style={styles.screen}
            contentContainerStyle={styles.messages}
            data={messages}
            inverted
            initialNumToRender={jumpTarget ? 50 : 12}
            onLayout={positionMessage}
            onContentSizeChange={positionMessage}
            onScrollToIndexFailed={({ index, averageItemLength }) => {
              if (!jumpPending.current) return;
              list.current?.scrollToOffset({
                offset: Math.max(0, index * averageItemLength),
                animated: false,
              });
              clearTimeout(jumpTimer.current);
              jumpTimer.current = setTimeout(positionMessage, 120);
            }}
            keyExtractor={(message) => message.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            onViewableItemsChanged={onVisible}
            viewabilityConfig={{
              viewAreaCoveragePercentThreshold: 50,
              minimumViewTime: 350,
            }}
            maintainVisibleContentPosition={
              jumped
                ? {
                    minIndexForVisible: 0,
                    autoscrollToTopThreshold: 50,
                  }
                : undefined
            }
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                tintColor={colors.olive}
                onRefresh={() => {
                  setRefreshing(true);
                  action.clearError();
                  sending.clearError();
                  photoAction.clearError();
                  void refresh().finally(() => setRefreshing(false));
                }}
              />
            }
            ListEmptyComponent={
              <View style={{ transform: [{ scaleY: -1 }] }}>
                <NothingHere />
              </View>
            }
            ListHeaderComponent={
              history.hasNewer || targetMessage ? (
                <View style={styles.newerActions}>
                  {history.hasNewer && (
                    <Pressable
                      disabled={history.newerLoading}
                      onPress={() => void history.newer()}
                      style={styles.earlier}
                    >
                      <Text style={styles.eventLinkText}>
                        {history.newerLoading ? "Loading…" : "Newer messages"}
                      </Text>
                    </Pressable>
                  )}
                  <Pressable
                    accessibilityLabel="Jump to latest messages"
                    onPress={() =>
                      router.setParams({
                        message: undefined,
                        jump: String(Date.now()),
                        latest: "1",
                      })
                    }
                    style={styles.earlier}
                  >
                    <Icon name="arrow-down" size={20} color={colors.olive} />
                  </Pressable>
                </View>
              ) : undefined
            }
            ListFooterComponent={
              history.hasMore && messages.length ? (
                <Pressable
                  style={styles.earlier}
                  disabled={history.olderLoading}
                  onPress={() => void history.older()}
                >
                  <Text style={styles.eventLinkText}>
                    {history.olderLoading ? "Loading…" : "Earlier messages"}
                  </Text>
                </Pressable>
              ) : undefined
            }
            onEndReached={() => void history.older()}
            onEndReachedThreshold={0.25}
            renderItem={({ item, index }) => {
              const own = item.author?.id === member?.id;
              const older = messages[index + 1];
              const dateBreak =
                !older ||
                new Date(older.createdAt).toDateString() !==
                  new Date(item.createdAt).toDateString();
              const grouped =
                !dateBreak &&
                !older.system &&
                !item.system &&
                older.author?.id === item.author?.id &&
                Math.abs(
                  Date.parse(item.createdAt) - Date.parse(older.createdAt),
                ) < 300000;
              return (
                <View>
                  {item.id === history.unreadMessage && (
                    <View style={styles.unreadDivider}>
                      <View style={styles.unreadLine} />
                      <Text style={styles.unreadLabel}>New messages</Text>
                      <View style={styles.unreadLine} />
                    </View>
                  )}
                  {dateBreak && (
                    <Text style={styles.day}>
                      {new Date(item.createdAt).toLocaleDateString("en-AU", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                      })}
                    </Text>
                  )}
                  {item.system ? (
                    <Text style={styles.system}>{item.body}</Text>
                  ) : (
                    <SwipeReply
                      own={own}
                      enabled={Boolean(
                        channel?.canPost && !item.deleted && !item.delivery,
                      )}
                      onReply={() => startReply(item)}
                    >
                      <View
                        style={[
                          styles.messageRow,
                          own && styles.ownRow,
                          !grouped && { marginTop: 10 },
                        ]}
                      >
                        {!own && channel?.kind !== "dm" && (
                          <View style={styles.avatarSpace}>
                            {!grouped && item.author && (
                              <Pressable
                                accessibilityLabel={`View ${item.author.name}’s profile`}
                                onPress={() => openMemberProfile(item.author!)}
                              >
                                <MemberAvatar member={item.author} size={30} />
                              </Pressable>
                            )}
                          </View>
                        )}
                        <View
                          style={[
                            styles.messageColumn,
                            own && { alignItems: "flex-end" },
                            channel?.kind === "announcements" && {
                              flex: 1,
                              maxWidth: "88%",
                            },
                          ]}
                        >
                          {!own && !grouped && channel?.kind !== "dm" && (
                            <Text style={styles.author}>
                              {item.author?.name ?? "Deleted member"}
                            </Text>
                          )}
                          <Pressable
                            disabled={item.deleted}
                            accessibilityRole={item.deleted ? "text" : "button"}
                            accessibilityLabel={
                              item.deleted
                                ? "Message deleted"
                                : `${item.body || "Photo"}. Message options`
                            }
                            accessibilityActions={
                              item.deleted
                                ? []
                                : [
                                    {
                                      name: "activate",
                                      label: "Message options",
                                    },
                                    ...(channel?.canPost &&
                                    !item.deleted &&
                                    !item.delivery
                                      ? [{ name: "reply", label: "Reply" }]
                                      : []),
                                  ]
                            }
                            onAccessibilityAction={({ nativeEvent }) => {
                              if (item.deleted) return;
                              if (nativeEvent.actionName === "reply")
                                startReply(item);
                              else {
                                action.clearError();

                                setSelected(item);
                              }
                            }}
                            delayLongPress={300}
                            onLongPress={
                              item.deleted
                                ? undefined
                                : () => {
                                    void impactAsync(
                                      ImpactFeedbackStyle.Light,
                                    ).catch(() => {});
                                    action.clearError();
                                    setSelected(item);
                                  }
                            }
                            style={({ pressed }) => [
                              styles.bubble,
                              own && styles.ownBubble,
                              pressed && {
                                opacity: 0.8,
                                transform: [{ scale: 0.98 }],
                              },
                            ]}
                          >
                            {item.reply && !item.deleted && (
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel="Go to original message"
                                onPress={() =>
                                  jumpToChatMessage(id, item.reply!.id)
                                }
                                style={{
                                  borderLeftWidth: 2,
                                  borderLeftColor: own
                                    ? colors.pale
                                    : colors.olive,
                                  paddingLeft: 9,
                                  marginBottom: 9,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 11,
                                    fontWeight: "600",
                                    color: own ? colors.pale : colors.olive,
                                  }}
                                >
                                  {item.reply.author?.name ?? "Deleted member"}
                                </Text>
                                <Text
                                  numberOfLines={2}
                                  style={{
                                    color: own ? colors.card : colors.muted,
                                    fontSize: 12,
                                    lineHeight: 17,
                                  }}
                                >
                                  {item.reply.deleted
                                    ? "Message deleted"
                                    : item.reply.body || "Photo"}
                                </Text>
                              </Pressable>
                            )}
                            {!item.deleted &&
                              item.photos?.map((photo) => (
                                <ChatPhoto
                                  key={photo.id}
                                  photo={photo}
                                  onOpen={setViewingPhoto}
                                  onLongPress={() => {
                                    void impactAsync(
                                      ImpactFeedbackStyle.Light,
                                    ).catch(() => {});
                                    action.clearError();
                                    setSelected(item);
                                  }}
                                />
                              ))}
                            {item.photoPending && !item.deleted && (
                              <Text
                                style={[
                                  styles.time,
                                  own && { color: colors.pale },
                                ]}
                              >
                                Photo awaiting review
                              </Text>
                            )}
                            {item.deleted ? (
                              <Text
                                style={[
                                  styles.deleted,
                                  own && { color: colors.pale },
                                ]}
                              >
                                Message deleted
                              </Text>
                            ) : item.body ? (
                              <ChatMessageText
                                body={item.body}
                                own={own}
                                mentions={item.mentions}
                                mentionEveryone={item.mentionEveryone}
                              />
                            ) : null}
                            <Text
                              style={[
                                styles.time,
                                own && { color: colors.pale },
                              ]}
                            >
                              {item.pinned ? "Pinned · " : ""}
                              {item.editedAt ? "Edited · " : ""}
                              {new Date(item.createdAt).toLocaleTimeString(
                                "en-AU",
                                { hour: "numeric", minute: "2-digit" },
                              )}
                            </Text>
                            {item.id === highlight && (
                              <View
                                pointerEvents="none"
                                style={[
                                  styles.messageHighlight,
                                  own && {
                                    borderColor: colors.forest,
                                    borderTopLeftRadius: 19,
                                    borderTopRightRadius: 8,
                                  },
                                ]}
                              />
                            )}
                          </Pressable>
                          {item.delivery && (
                            <Pressable
                              accessibilityLabel="Pending message options"
                              onPress={() => {
                                action.clearError();
                                setSelected(item);
                              }}
                              style={styles.read}
                            >
                              <Icon
                                name={
                                  item.delivery === "failed"
                                    ? "alert-circle-outline"
                                    : "time-outline"
                                }
                                size={14}
                                color={
                                  item.delivery === "failed"
                                    ? colors.danger
                                    : colors.muted
                                }
                              />
                              <Text style={styles.readText}>
                                {item.delivery === "failed"
                                  ? "Not sent · Retry"
                                  : item.delivery === "sending"
                                    ? "Sending…"
                                    : "Waiting for connection"}
                              </Text>
                            </Pressable>
                          )}
                          {item.reactions.length > 0 && (
                            <View style={styles.reactions}>
                              {item.reactions.map((reaction) => (
                                <Pressable
                                  key={reaction.emoji}
                                  disabled={action.busy || channel?.locked}
                                  accessibilityLabel={`${reaction.emoji}, ${reaction.count} reactions${reaction.mine ? ", yours" : ""}`}
                                  onPress={() => react(item, reaction.emoji)}
                                  style={[
                                    styles.reaction,
                                    reaction.mine && styles.myReaction,
                                  ]}
                                >
                                  <Text style={styles.reactionText}>
                                    {reaction.emoji} {reaction.count}
                                  </Text>
                                </Pressable>
                              ))}
                            </View>
                          )}
                          {channel?.canSeeReads &&
                            !item.deleted &&
                            item.reads &&
                            item.reads.count > 0 && (
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`Read by ${item.reads.count} ${item.reads.count === 1 ? "person" : "people"}`}
                                onPress={() => readers(item)}
                                style={styles.read}
                                hitSlop={6}
                              >
                                <View
                                  style={{
                                    flexDirection: "row",
                                    paddingRight: 3,
                                  }}
                                >
                                  {item.reads.people
                                    .slice(0, 3)
                                    .map((person, index) => (
                                      <View
                                        key={person.id}
                                        style={{
                                          marginLeft: index ? -6 : 0,
                                          borderWidth: 2,
                                          borderColor: colors.paper,
                                          borderRadius: 16,
                                        }}
                                      >
                                        <MemberAvatar
                                          member={person}
                                          size={23}
                                        />
                                      </View>
                                    ))}
                                </View>
                                {item.reads.count > 3 && (
                                  <Text style={styles.readText}>
                                    +{item.reads.count - 3}
                                  </Text>
                                )}
                              </Pressable>
                            )}
                        </View>
                      </View>
                    </SwipeReply>
                  )}
                </View>
              );
            }}
          />
        )}
        <View style={styles.error}>
          {!!photos.length && (
            <Text style={{ color: colors.muted }}>
              Club admins review photos before sharing.
            </Text>
          )}
          <ErrorText
            message={
              history.error ||
              sending.error ||
              photoAction.error ||
              (!selected && !deleteTarget ? action.error : null)
            }
          />
        </View>
        {channel?.canPost && (reply || editing) && (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingHorizontal: 20,
              paddingTop: 10,
            }}
          >
            <View
              style={{
                flex: 1,
                borderLeftWidth: 2,
                borderLeftColor: colors.olive,
                paddingLeft: 10,
              }}
            >
              <Text
                style={{ color: colors.olive, fontSize: 12, fontWeight: "600" }}
              >
                {editing
                  ? "Edit message"
                  : `Reply to ${reply?.author?.name ?? "member"}`}
              </Text>
              <Text
                numberOfLines={1}
                style={{ color: colors.muted, fontSize: 13 }}
              >
                {editing?.body ?? reply?.body}
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Cancel reply or edit"
              hitSlop={10}
              onPress={() => {
                if (editing) setText("");
                setReply(null);
                setEditing(null);
              }}
            >
              <Icon name="close" size={21} color={colors.muted} />
            </Pressable>
          </View>
        )}
        {channel?.canPost && !editing && photos.length > 0 && (
          <ChatAttachments
            photos={photos}
            disabled={sending.busy || photoAction.busy}
            onOpen={setViewingPhoto}
            onRemove={(photo) => {
              setPhotos((old) => old.filter((item) => item.id !== photo.id));
              if (member) void photoFiles.remove(member.id, photo.id);
            }}
          />
        )}
        {mention && mentionCount > 0 && (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={[
              styles.mentionList,
              { height: Math.min(160, mentionCount * 50) },
            ]}
          >
            {suggestEveryone && (
              <Pressable
                style={styles.mentionPerson}
                onPress={() => {
                  const next =
                    text.slice(0, mention.start) +
                    "@everyone " +
                    text.slice(mention.end);
                  setText(next);
                  const cursor = mention.start + 10;
                  setSelection({ start: cursor, end: cursor });
                  input.current?.focus();
                }}
              >
                <View
                  style={{
                    width: 30,
                    height: 30,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon name="people-outline" size={24} color={colors.olive} />
                </View>
                <Text style={styles.mentionName}>Everyone</Text>
              </Pressable>
            )}
            {mentionResults.map((person) => (
              <Pressable
                key={person.id}
                style={styles.mentionPerson}
                onPress={() => {
                  const next = insertMention(text, mention, person);
                  setText(next);
                  setMentions((old) => [
                    ...old.filter((item) => item.id !== person.id),
                    person,
                  ]);
                  const cursor = mention.start + person.name.length + 2;
                  setSelection({ start: cursor, end: cursor });
                  input.current?.focus();
                }}
              >
                <MemberAvatar member={person} size={30} />
                <Text numberOfLines={1} style={styles.mentionName}>
                  {person.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
        {channel?.canPost ? (
          <View style={styles.composer}>
            {!editing && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Attach photos"
                disabled={
                  !draftReady ||
                  photos.length >= 4 ||
                  photoAction.busy ||
                  sending.busy
                }
                style={styles.attach}
                onPress={() =>
                  void photoAction.run(async () => {
                    if (!member) return;
                    const picked = await pickPhotos(
                      member.id,
                      4 - photos.length,
                    );
                    setPhotos((old) => [...old, ...picked].slice(0, 4));
                  })
                }
              >
                {photoAction.busy ? (
                  <ActivityIndicator color={colors.olive} />
                ) : (
                  <Icon
                    name="image-outline"
                    size={24}
                    color={photos.length >= 4 ? colors.muted : colors.olive}
                  />
                )}
              </Pressable>
            )}
            <TextInput
              ref={input}
              accessibilityLabel="Message"
              placeholder="Message"
              placeholderTextColor={colors.muted}
              multiline
              maxLength={4000}
              value={text}
              onChangeText={setText}
              selection={selection}
              onSelectionChange={({ nativeEvent }) =>
                setSelection(nativeEvent.selection)
              }
              editable={draftReady && !sending.busy}
              style={styles.messageInput}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                sending.busy ? "Sending message" : "Send message"
              }
              disabled={
                (!text.trim() && !photos.length && !editing?.photos?.length) ||
                !draftReady ||
                sending.busy ||
                photoAction.busy
              }
              onPress={send}
              style={[
                styles.send,
                ((!text.trim() && !photos.length && !editing?.photos?.length) ||
                  sending.busy ||
                  photoAction.busy) && { opacity: 0.45 },
              ]}
            >
              {sending.busy ? (
                <ActivityIndicator color={colors.card} />
              ) : (
                <Icon name="arrow-up" size={23} color={colors.card} />
              )}
            </Pressable>
          </View>
        ) : channel?.locked ? (
          <Text style={styles.closed}>
            <Icon name="lock-closed-outline" size={14} color={colors.muted} />{" "}
            Chat locked
          </Text>
        ) : channel?.cancelled ? (
          <Text style={styles.closed}>Event cancelled</Text>
        ) : null}
        <Animated.View style={keyboardSafeArea} />
      </KeyboardAvoidingView>
      <Modal
        transparent
        visible={Boolean(selected)}
        onDismiss={() => {
          const next = afterMenuClose.current;
          afterMenuClose.current = null;
          next?.();
        }}
        onRequestClose={() => {
          if (!action.busy) setSelected(null);
        }}
      >
        <View style={styles.overlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close message options"
            disabled={action.busy}
            onPress={() => setSelected(null)}
          />
          <View style={styles.menu} accessibilityViewIsModal>
            <View style={styles.menuHeading}>
              <Text style={styles.menuTitle}>Message</Text>
              <Pressable
                hitSlop={12}
                disabled={action.busy}
                accessibilityLabel="Close message options"
                onPress={() => setSelected(null)}
              >
                <Icon name="close" size={23} color={colors.forest} />
              </Pressable>
            </View>
            {selected &&
              !selected.deleted &&
              !selected.delivery &&
              !channel?.locked && (
                <View style={styles.emojiPicker}>
                  {chatReactions.map((emoji) => (
                    <Pressable
                      key={emoji}
                      disabled={action.busy}
                      accessibilityLabel={`React ${emoji}`}
                      onPress={() => react(selected, emoji)}
                      style={[
                        styles.emoji,
                        selected.reactions.some(
                          (r) => r.emoji === emoji && r.mine,
                        ) && styles.myReaction,
                      ]}
                    >
                      <Text style={{ fontSize: 24 }}>{emoji}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            {selected &&
              !selected.deleted &&
              !selected.delivery &&
              (selected.author?.id === member?.id || channel?.canModerate) && (
                <Button
                  destructive
                  disabled={action.busy}
                  onPress={() => {
                    const message = selected;
                    afterMenuClose.current = () => setDeleteTarget(message);
                    setSelected(null);
                  }}
                >
                  Delete message
                </Button>
              )}
            {selected &&
              !selected.deleted &&
              !selected.delivery &&
              channel?.canPin &&
              (channel.canPost || selected.pinned) && (
                <Button
                  secondary
                  disabled={action.busy}
                  onPress={() =>
                    void action.run(async () => {
                      const { error } = await database().rpc("chat_pin", {
                        message: selected.id,
                        pinned: !selected.pinned,
                      });
                      if (error) throw error;
                      setSelected(null);
                      await refresh();
                    })
                  }
                >
                  <PinIcon size={18} color={colors.forest} />{" "}
                  {selected.pinned ? "Unpin message" : "Pin message"}
                </Button>
              )}
            {selected && selected.delivery && (
              <>
                <ErrorText message={selected.deliveryError ?? null} />
                <Button
                  disabled={selected.delivery === "sending" || action.busy}
                  onPress={() =>
                    void action.run(async () => {
                      const entry = outbox.find(
                        (entry) => entry.id === selected.id,
                      );
                      if (entry) {
                        setSelected(null);
                        await chatOutbox.retry(entry);
                        await refresh();
                      }
                    })
                  }
                >
                  Retry
                </Button>
                <Button
                  secondary
                  disabled={selected.delivery === "sending" || action.busy}
                  onPress={() =>
                    void action.run(async () => {
                      const entry = outbox.find(
                        (entry) => entry.id === selected.id,
                      );
                      if (entry) await chatOutbox.discard(entry);
                      setSelected(null);
                    })
                  }
                >
                  Discard retry
                </Button>
              </>
            )}
            {selected &&
              !selected.deleted &&
              !selected.delivery &&
              channel?.canPost && (
                <Button
                  secondary
                  onPress={() => {
                    startReply(selected);
                  }}
                >
                  Reply
                </Button>
              )}
            {selected &&
              !selected.deleted &&
              !selected.delivery &&
              selected.author?.id === member?.id &&
              channel?.canPost && (
                <Button
                  secondary
                  onPress={() => {
                    setEditing(selected);
                    setText(selected.body);
                    setSelection({
                      start: selected.body.length,
                      end: selected.body.length,
                    });
                    setReply(null);
                    afterMenuClose.current = () => input.current?.focus();
                    setSelected(null);
                  }}
                >
                  Edit message
                </Button>
              )}
            {selected &&
              !selected.deleted &&
              !selected.system &&
              !selected.delivery &&
              selected.author?.id !== member?.id && (
                <Button
                  secondary
                  onPress={() => {
                    const target = selected.id;
                    afterMenuClose.current = () => setReportTarget(target);
                    setSelected(null);
                  }}
                >
                  Report message
                </Button>
              )}
            <ErrorText message={action.error} />
          </View>
        </View>
      </Modal>
      <ReportDialog
        id={reportTarget}
        kind="message"
        onClose={() => setReportTarget(null)}
      />
      <PhotoViewer photo={viewingPhoto} onClose={() => setViewingPhoto(null)} />
      <EventConfirmation
        visible={Boolean(deleteTarget)}
        title="Delete message?"
        message="This removes the message for everyone."
        confirmLabel="Delete message"
        destructive
        busy={action.busy}
        error={action.error}
        onClose={() => {
          setDeleteTarget(null);
          action.clearError();
        }}
        onConfirm={() =>
          void action.run(async () => {
            if (!deleteTarget) return;
            const { error } = await database().rpc("chat_delete_message", {
              message: deleteTarget.id,
            });
            if (error) throw error;
            setDeleteTarget(null);
            await refresh();
          })
        }
      />
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  unreadDivider: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginVertical: 18,
  },
  unreadLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.olive,
  },
  unreadLabel: { color: colors.olive, fontSize: 12, fontWeight: "600" },
  attach: {
    width: 32,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  mentionList: {
    flexGrow: 0,
    maxHeight: 160,
    marginHorizontal: 16,
    backgroundColor: colors.card,
    borderRadius: 12,
  },
  mentionPerson: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    height: 50,
  },
  mentionName: { color: colors.forest, fontSize: 15 },
  pinBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 11,
    backgroundColor: colors.pale,
  },
  pinText: { flex: 1, color: colors.forest, fontSize: 13 },
  pinCount: { color: colors.olive, fontSize: 12 },
  messageHighlight: {
    position: "absolute",
    top: -3,
    right: -3,
    bottom: -3,
    left: -3,
    borderWidth: 1.5,
    borderColor: colors.olive,
    borderRadius: 19,
    borderTopLeftRadius: 8,
  },
  newerActions: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
  },
  screen: { flex: 1, backgroundColor: colors.paper },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  headerTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: 230,
  },
  headerText: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: "600",
    color: colors.forest,
  },
  eventLink: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  eventLinkText: { fontSize: 13, color: colors.olive, fontWeight: "500" },
  messages: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    width: "100%",
    maxWidth: 700,
    alignSelf: "center",
  },
  messageRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginTop: 4,
  },
  ownRow: { justifyContent: "flex-end" },
  avatarSpace: { width: 30, paddingTop: 4 },
  messageColumn: { maxWidth: "82%", alignItems: "flex-start", gap: 4 },
  author: {
    fontSize: 12,
    color: colors.olive,
    fontWeight: "600",
    paddingLeft: 3,
    paddingBottom: 1,
  },
  bubble: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderTopLeftRadius: 5,
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 8,
    minWidth: 75,
  },
  ownBubble: {
    backgroundColor: colors.olive,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 5,
  },
  body: { fontSize: 16, lineHeight: 23, color: colors.ink },
  deleted: { fontStyle: "italic", color: colors.muted, fontSize: 14 },
  time: {
    alignSelf: "flex-end",
    fontSize: 10,
    color: colors.muted,
    paddingTop: 4,
  },
  day: {
    textAlign: "center",
    color: colors.muted,
    fontSize: 11,
    fontWeight: "500",
    marginTop: 20,
    marginBottom: 12,
  },
  system: {
    textAlign: "center",
    color: colors.muted,
    fontSize: 12,
    marginVertical: 12,
  },
  reactions: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
  reaction: {
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  myReaction: { borderColor: colors.olive, backgroundColor: colors.pale },
  reactionText: { fontSize: 13, color: colors.forest },
  read: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 4,
  },
  readText: { fontSize: 11, color: colors.olive },
  earlier: { padding: 16, alignItems: "center" },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  messageInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 140,
    borderRadius: 20,
    backgroundColor: colors.card,
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 11,
    fontSize: 16,
    lineHeight: 22,
    color: colors.ink,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.olive,
    justifyContent: "center",
    alignItems: "center",
  },
  error: { paddingHorizontal: 16 },
  closed: {
    textAlign: "center",
    color: colors.muted,
    padding: 16,
    fontSize: 13,
  },
  overlay: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  menu: {
    width: "100%",
    maxWidth: 380,
    backgroundColor: colors.paper,
    borderRadius: 20,
    padding: 20,
    gap: 16,
  },
  menuHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  menuTitle: { color: colors.forest, fontSize: 19, fontWeight: "600" },
  emojiPicker: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 4,
  },
  emoji: {
    flex: 1,
    maxWidth: 54,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "transparent",
  },
});
