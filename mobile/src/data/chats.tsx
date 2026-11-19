import { visibleChatChannels } from "../domain/chat-list";
import { refreshMessageRange } from "../domain/chat-window";
import {
  cacheChat,
  cachedChat,
  cacheChatList,
  cachedChatList,
  forgetChat,
  chatOutbox,
  setChatOwner,
  useOutbox,
} from "./chat-store";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import { AppState } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { database } from "./supabase";
import { useClub } from "./club-provider";
import type { ChatChannel, ChatHistory } from "../domain/chat";
import { mergeMessages } from "../domain/chat";

type ChatState = {
  channels: ChatChannel[];
  loading: boolean;
  error: string | null;
  revision: number;
  refresh: () => Promise<void>;
};
const ChatContext = createContext<ChatState | null>(null);
export function ChatsProvider({ children }: PropsWithChildren) {
  const { member, onboardingComplete } = useClub();
  return (
    <ChatSession
      key={member?.id ?? "signed-out"}
      owner={member?.id ?? null}
      enabled={Boolean(member && onboardingComplete)}
    >
      {children}
    </ChatSession>
  );
}
function ChatSession({
  enabled,
  owner,
  children,
}: PropsWithChildren<{ enabled: boolean; owner: string | null }>) {
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const alive = useRef(true);
  const serverLoaded = useRef(false);
  const pendingMessages = useOutbox(owner ?? undefined, "");
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    const request = ++sequence.current;
    try {
      const { data, error } = await database().rpc("chat_list");
      if (error) throw error;
      if (!alive.current || request !== sequence.current) return;
      serverLoaded.current = true;
      setChannels(data ?? []);
      if (owner) await cacheChatList(owner, data ?? []).catch(() => {});
      setError(null);
      setRevision((value) => value + 1);
    } catch {
      if (alive.current && request === sequence.current)
        setError("Couldn’t refresh chats. Pull down to try again.");
    } finally {
      if (alive.current && request === sequence.current) setLoading(false);
    }
  }, [enabled, owner]);
  useEffect(() => {
    alive.current = true;
    if (!enabled || !owner) return;
    setChatOwner(owner);
    void cachedChatList(owner).then((saved) => {
      if (alive.current && !serverLoaded.current && saved.length)
        setChannels(saved);
    });
    const initial = setTimeout(() => {
      void refresh();
      void chatOutbox.flush(owner);
    }, 0);
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const invalidate = () => {
      if (AppState.currentState !== "active") return;
      clearTimeout(debounce);
      debounce = setTimeout(() => void refresh(), 180);
    };
    const live = database()
      .channel("club-chat-changes")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "chat_activity" },
        invalidate,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void refresh();
      });
    // Reconcile access changes too: a revoked subscription cannot deliver its own revocation.
    const interval = setInterval(() => {
      if (AppState.currentState === "active") {
        void chatOutbox.flush(owner).then(() => refresh());
      }
    }, 20000);
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void chatOutbox.flush(owner).then(() => refresh());
      }
    });
    return () => {
      alive.current = false;
      setChatOwner(null);
      clearTimeout(initial);
      clearTimeout(debounce);
      clearInterval(interval);
      app.remove();
      void database().removeChannel(live);
    };
  }, [enabled, owner, refresh]);
  const visibleChannels = visibleChatChannels(channels, pendingMessages);
  return (
    <ChatContext.Provider
      value={{ channels: visibleChannels, loading, error, revision, refresh }}
    >
      {children}
    </ChatContext.Provider>
  );
}
export function useChats() {
  const context = useContext(ChatContext);
  if (!context) throw new Error("ChatsProvider missing");
  return context;
}
export function openChat(id: string) {
  router.dismissAll();
  router.navigate("/chats");
  router.push({ pathname: "/chat/[id]", params: { id } });
}
export function jumpToChatMessage(channel: string, message: string) {
  router.dismissTo({
    pathname: "/chat/[id]",
    params: { id: channel, message, jump: String(Date.now()) },
  });
}
export async function openEventChat(id: string) {
  const { data, error } = await database().rpc("chat_event", { event_id: id });
  if (error) throw error;
  openChat(data);
}
export async function openDirectChat(id: string) {
  const { data, error } = await database().rpc("chat_open_dm", {
    target_member: id,
  });
  if (error) throw error;
  openChat(data);
}
export function useChatHistory(
  id: string,
  targetMessage?: string,
  openAtUnread = false,
) {
  const { revision } = useChats();
  const owner = useClub().member?.id;
  const [data, setData] = useState<ChatHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [olderLoading, setOlderLoading] = useState(false);
  const [newerLoading, setNewerLoading] = useState(false);
  const [hasNewer, setHasNewer] = useState(false);
  const bounded = useRef(false);
  const opened = useRef(false);
  const [opening, setOpening] = useState(true);
  const [unreadMessage, setUnreadMessage] = useState<string | null>(null);
  const fetchingNewer = useRef(false);
  const generation = useRef(0);
  const fetchingOlder = useRef(false);
  const focused = useRef(false);
  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    const current = () => focused.current && request === generation.current;
    let saved: ChatHistory | null = null;
    try {
      if (owner && !targetMessage && !dataRef.current) {
        saved = await cachedChat(owner, id);
        if (current() && saved && !openAtUnread) setData(saved);
      }
      if (openAtUnread && !targetMessage && !opened.current) {
        const result = await database().rpc("chat_unread_window", {
          channel: id,
        });
        if (!current()) return;
        if (result.error) throw result.error;
        bounded.current = result.data.hasNewer;
        setHasNewer(result.data.hasNewer);
        setHasMore(result.data.hasOlder);
        setUnreadMessage(result.data.unreadMessage);
        dataRef.current = result.data;
        setData(result.data);
        if (owner && !bounded.current)
          void cacheChat(owner, result.data).catch(() => {});
      } else if (targetMessage && !opened.current) {
        const result = await database().rpc("chat_message_window", {
          channel: id,
          target_message: targetMessage,
        });
        if (!current()) return;
        if (result.error) throw result.error;
        bounded.current = result.data.hasNewer;
        setHasNewer(result.data.hasNewer);
        setHasMore(result.data.hasOlder);
        dataRef.current = result.data;
        setData(result.data);
      } else {
        const result = await refreshMessageRange(
          async (before) => {
            const page = await database().rpc("chat_history", {
              channel: id,
              before_seq: before,
            });
            if (page.error) throw page.error;
            return page.data;
          },
          dataRef.current,
          bounded.current,
          current,
        );
        if (!result || !current()) return;
        dataRef.current = result.data;
        setData(result.data);
        setHasMore(result.hasOlder);
        if (owner && !bounded.current)
          void cacheChat(owner, result.data).catch(() => {});
      }
      opened.current = true;
      setOpening(false);
      setError(null);
    } catch (cause) {
      if (!current()) return;
      const code =
        cause && typeof cause === "object" && "code" in cause
          ? cause.code
          : null;
      if (code === "42501" || code === "22023") {
        dataRef.current = null;
        setData(null);
        if (owner) await forgetChat(owner, id);
      }
      if (code !== "42501" && code !== "22023" && !dataRef.current && saved)
        setData(saved);
      setError(
        code === "42501"
          ? "Chat unavailable."
          : code === "22023"
            ? "Message unavailable."
            : "Couldn’t refresh messages. Pull down to try again.",
      );
    }
  }, [id, owner, targetMessage, openAtUnread]);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      void refresh();
      return () => {
        focused.current = false;
        generation.current++;
      };
    }, [refresh]),
  );
  useEffect(() => {
    if (focused.current) void refresh();
  }, [revision, refresh]);
  const older = async () => {
    const before = dataRef.current?.messages.at(-1)?.seq;
    if (
      !opened.current ||
      !focused.current ||
      !before ||
      !hasMore ||
      fetchingOlder.current
    )
      return;
    const request = generation.current;
    fetchingOlder.current = true;
    setOlderLoading(true);
    try {
      const result = await database().rpc("chat_history", {
        channel: id,
        before_seq: before,
      });
      if (!focused.current || request !== generation.current) return;
      if (result.error) throw result.error;
      setData((value) =>
        value
          ? {
              ...value,
              messages: mergeMessages(value.messages, result.data.messages),
            }
          : value,
      );
      setHasMore(result.data.messages.length === 50);
      setError(null);
    } catch (cause) {
      if (focused.current && request === generation.current) {
        if (
          cause &&
          typeof cause === "object" &&
          "code" in cause &&
          cause.code === "42501"
        ) {
          dataRef.current = null;
          setData(null);
          if (owner) await forgetChat(owner, id).catch(() => {});
          setError("Chat unavailable.");
        } else setError("Couldn’t load earlier messages. Try again.");
      }
    } finally {
      fetchingOlder.current = false;
      setOlderLoading(false);
    }
  };
  const newer = async () => {
    const after = dataRef.current?.messages[0]?.seq;
    if (
      !opened.current ||
      !focused.current ||
      after === undefined ||
      !hasNewer ||
      fetchingNewer.current
    )
      return;
    const request = generation.current;
    fetchingNewer.current = true;
    setNewerLoading(true);
    try {
      const result = await database().rpc("chat_message_window", {
        channel: id,
        after_seq: after,
      });
      if (!focused.current || request !== generation.current) return;
      if (result.error) throw result.error;
      setData((value) =>
        value
          ? {
              ...value,
              messages: mergeMessages(value.messages, result.data.messages),
            }
          : value,
      );
      bounded.current = result.data.hasNewer;
      setHasNewer(result.data.hasNewer);
      setError(null);
    } catch (cause) {
      if (focused.current && request === generation.current) {
        if (
          cause &&
          typeof cause === "object" &&
          "code" in cause &&
          cause.code === "42501"
        ) {
          dataRef.current = null;
          setData(null);
          if (owner) await forgetChat(owner, id).catch(() => {});
          setError("Chat unavailable.");
        } else setError("Couldn’t load newer messages. Try again.");
      }
    } finally {
      fetchingNewer.current = false;
      setNewerLoading(false);
    }
  };
  return {
    data,
    error,
    refresh,
    older,
    hasMore,
    olderLoading,
    newer,
    hasNewer,
    newerLoading,
    opening,
    unreadMessage,
  };
}
