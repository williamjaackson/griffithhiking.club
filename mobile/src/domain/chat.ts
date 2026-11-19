import type { Photo } from "./photos.ts";
import type { MemberSummary } from "./club.ts";
export const chatReactions = ["❤️", "👍", "😂", "😭", "🎉"] as const;
export type ChatNotificationMode = "all" | "mentions" | "muted";
export type ChatChannel = {
  id: string;
  kind: "announcements" | "event" | "dm";
  eventId: string | null;
  title: string;
  imageUrl: string | null;
  peer: MemberSummary | null;
  canPost: boolean;
  canPin?: boolean;
  locked?: boolean;
  canLock?: boolean;
  hidden?: boolean;
  canModerate: boolean;
  canSeeReads: boolean;
  cancelled: boolean;
  muted?: boolean;
  notificationMode?: ChatNotificationMode;
  preview: string | null;
  updatedAt: string;
  unread: number;
};
export type ChatMessage = {
  id: string;
  seq: number;
  author: MemberSummary | null;
  body: string;
  system: boolean;
  createdAt: string;
  deleted: boolean;
  editedAt?: string | null;
  photoPending?: boolean;
  photos?: Photo[];
  mentions?: MemberSummary[];
  mentionEveryone?: boolean;
  pinned?: boolean;
  reads?: { count: number; people: MemberSummary[] } | null;
  reply?: {
    id: string;
    author: MemberSummary | null;
    body: string;
    deleted: boolean;
  } | null;
  delivery?: "pending" | "sending" | "failed";
  deliveryError?: string;
  reactions: { emoji: string; count: number; mine: boolean }[];
};
export type ChatHistory = {
  channel: ChatChannel;
  messages: ChatMessage[];
  lastRead: number;
  pinned?: ChatMessage[];
};
export type ChatPerson = MemberSummary & { readAt?: string };

// Fresh server rows replace cached versions (including deletions and reactions).
export function mergeMessages(
  previous: ChatMessage[],
  incoming: ChatMessage[],
) {
  const rows = new Map(previous.map((message) => [message.id, message]));
  for (const message of incoming) rows.set(message.id, message);
  return [...rows.values()].sort((a, b) => b.seq - a.seq);
}
export function chatPreview(channel: ChatChannel) {
  return (
    channel.preview ||
    (channel.kind === "announcements"
      ? "Club announcements"
      : "No messages yet")
  );
}
