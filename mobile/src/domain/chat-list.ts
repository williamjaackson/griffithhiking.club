import type { ChatChannel } from "./chat.ts";
import type { OutboxEntry } from "./chat-outbox.ts";
export function visibleChatChannels(
  channels: ChatChannel[],
  pending: OutboxEntry[],
) {
  const hidden = new Set(
    channels.filter((chat) => chat.hidden).map((chat) => chat.id),
  );
  const visible = channels.filter((chat) => !chat.hidden);
  for (const entry of pending)
    if (
      entry.channelInfo?.kind === "dm" &&
      !hidden.has(entry.channel) &&
      !visible.some((chat) => chat.id === entry.channel)
    ) {
      visible.push({
        ...entry.channelInfo,
        hidden: false,
        unread: 0,
        preview:
          entry.state === "failed" ? "Message not sent" : entry.body || "Photo",
      });
    }
  return visible;
}
export function chatSections(channels: ChatChannel[], search: string) {
  const query = search.trim().toLowerCase();
  const matches = channels.filter(
    (chat) => !chat.hidden && chat.title.toLowerCase().includes(query),
  );
  const archived = (chat: ChatChannel) =>
    chat.kind === "event" && (chat.locked || chat.cancelled);
  return {
    active: matches.filter((chat) => !archived(chat)),
    old: matches.filter(archived),
  };
}
