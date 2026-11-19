import { photoFiles } from "./photo-files";
import { uploadPhoto } from "./photos";
import { useEffect, useState } from "react";
import { localStore } from "./local-store";
import { database } from "./supabase";
import { createChatOutbox, type OutboxEntry } from "../domain/chat-outbox";
import type { ChatChannel, ChatHistory } from "../domain/chat";
let owner: string | null = null;
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};
export const chatOutbox = createChatOutbox(
  localStore,
  async (entry) => {
    if (owner !== entry.owner) throw new Error("Account changed.");
    for (const photo of entry.photos ?? []) {
      if (owner !== entry.owner) throw new Error("Account changed.");
      await uploadPhoto(entry.owner, entry.channel, photo);
    }
    if (owner !== entry.owner) throw new Error("Account changed.");
    const { error } = await database()
      .rpc("chat_send", {
        channel: entry.channel,
        message_id: entry.id,
        message_body: entry.body,
        reply_to_message: entry.reply?.id,
        sender_id: entry.owner,
        photo_ids: entry.photos?.map((photo) => photo.id),
        mentioned_members: entry.mentions?.map((person) => person.id),
        mention_everyone: entry.mentionEveryone,
      })
      .abortSignal(AbortSignal.timeout(12000));
    if (error) throw error;
  },
  (expected) => owner === expected,
  changed,
  async (entry) => {
    await Promise.all(
      (entry.photos ?? []).map((photo) =>
        photoFiles.remove(entry.owner, photo.id),
      ),
    );
  },
);
export function setChatOwner(value: string | null) {
  owner = value;
}
export async function clearChatData(id: string) {
  if (owner === id) owner = null;
  await photoFiles.clear(id).catch(() => {});
  for (const row of await localStore.list(`${id}/chat/`))
    await localStore.remove(row.key);
  changed();
}
export function useOutbox(id: string | undefined, channel: string) {
  const [rows, setRows] = useState<OutboxEntry[]>([]);
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      if (id)
        void chatOutbox.entries(id).then((entries) => {
          if (alive)
            setRows(
              entries.filter((entry) => !channel || entry.channel === channel),
            );
        });
    };
    refresh();
    listeners.add(refresh);
    return () => {
      alive = false;
      listeners.delete(refresh);
    };
  }, [id, channel]);
  return rows;
}
export async function cachedChat(
  id: string,
  channel: string,
): Promise<ChatHistory | null> {
  try {
    const value = await localStore.get(`${id}/chat/history/${channel}`);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}
export async function cacheChat(id: string, data: ChatHistory) {
  if (owner !== id) return;
  for (const message of data.messages) {
    if (message.author?.id === id) {
      const key = `${id}/chat/outbox/${message.id}`;
      const queued = await localStore.get(key);
      if (queued) {
        await chatOutbox.discard(JSON.parse(queued) as OutboxEntry);
        changed();
      }
    }
  }
  // Keep a bounded recent history; older pages are fetched on demand.
  await localStore.set(
    `${id}/chat/history/${data.channel.id}`,
    JSON.stringify({ ...data, messages: data.messages.slice(0, 150) }),
  );
}
export async function forgetChat(id: string, channel: string) {
  await localStore.remove(`${id}/chat/history/${channel}`);
}
export async function cacheChatList(id: string, channels: ChatChannel[]) {
  if (owner !== id) return;
  await localStore.set(`${id}/chat/channels`, JSON.stringify(channels));
  const allowed = new Set(channels.map((channel) => channel.id));
  for (const row of await localStore.list(`${id}/chat/history/`))
    if (!allowed.has(row.key.split("/").at(-1)!))
      await localStore.remove(row.key);
}
export async function cachedChatList(id: string): Promise<ChatChannel[]> {
  try {
    return JSON.parse((await localStore.get(`${id}/chat/channels`)) ?? "[]");
  } catch {
    return [];
  }
}

export async function readChatDraft(id: string, channel: string) {
  return localStore.get(`${id}/chat/draft/${channel}`);
}
export async function writeChatDraft(
  id: string,
  channel: string,
  draft: string,
) {
  if (owner !== id) return;
  const key = `${id}/chat/draft/${channel}`;
  await localStore.set(key, draft);
  if (owner !== id) await localStore.remove(key);
}
