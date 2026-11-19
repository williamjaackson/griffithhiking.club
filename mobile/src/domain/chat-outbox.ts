import type { PendingPhoto } from "./photos.ts";
import type { MemberSummary } from "./club.ts";
import type { ChatMessage, ChatChannel } from "./chat.ts";
export type OutboxEntry = {
  id: string;
  owner: string;
  channel: string;
  body: string;
  photos?: PendingPhoto[];
  mentions?: MemberSummary[];
  mentionEveryone?: boolean;
  createdAt: string;
  reply: ChatMessage["reply"];
  channelInfo?: ChatChannel;
  attempts: number;
  state: "pending" | "sending" | "failed";
  error?: string;
};
type Store = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  list(prefix: string): Promise<{ key: string; value: string }[]>;
};
export function createChatOutbox(
  store: Store,
  send: (entry: OutboxEntry) => Promise<void>,
  active: (owner: string) => boolean,
  changed: () => void,
  removed: (entry: OutboxEntry) => Promise<void> = async () => {},
) {
  const runs = new Map<string, Promise<void>>();
  const prefix = (owner: string) => `${owner}/chat/outbox/`;
  const key = (entry: Pick<OutboxEntry, "id" | "owner">) =>
    prefix(entry.owner) + entry.id;
  const entries = async (owner: string): Promise<OutboxEntry[]> =>
    (await store.list(prefix(owner)))
      .map(({ value }) => JSON.parse(value) as OutboxEntry)
      .filter((entry) => entry.owner === owner)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const save = async (entry: OutboxEntry) => {
    if (!active(entry.owner)) return;
    await store.set(key(entry), JSON.stringify(entry));
    if (!active(entry.owner)) await store.remove(key(entry));
    changed();
  };
  async function flush(owner: string) {
    if (runs.has(owner)) return runs.get(owner);
    const run = (async () => {
      while (active(owner)) {
        const entry = (await entries(owner)).find(
          (entry) => entry.state !== "failed",
        );
        if (!entry || !active(owner)) return;
        if (entry.state === "failed" || !(await store.get(key(entry))))
          continue;
        // A persisted 'sending' entry may have lost its acknowledgement. Retry the same UUID.
        await save({ ...entry, state: "sending" });
        try {
          await send(entry);
          await store.remove(key(entry));
          await removed(entry).catch(() => {});
          changed();
        } catch (cause) {
          if (!active(owner) || !(await store.get(key(entry)))) return;
          const permanent = Boolean(
            cause &&
            typeof cause === "object" &&
            "code" in cause &&
            ["42501", "22023", "23503"].includes(String(cause.code)),
          );
          const attempts = entry.attempts + 1;
          await save({
            ...entry,
            attempts,
            state: permanent || attempts >= 5 ? "failed" : "pending",
            error:
              permanent &&
              cause &&
              typeof cause === "object" &&
              "message" in cause
                ? String(cause.message)
                : "Delivery hasn’t been confirmed.",
          });
          // Preserve message ordering during a network outage.
          if (!permanent) break;
        }
      }
    })().finally(() => runs.delete(owner));
    runs.set(owner, run);
    return run;
  }
  return {
    entries,
    flush,
    enqueue: async (entry: OutboxEntry) => {
      if (!active(entry.owner))
        throw new Error("Sign in again to send this message.");
      await save(entry);
    },
    retry: async (entry: OutboxEntry) => {
      await save({ ...entry, state: "pending", attempts: 0, error: undefined });
      await flush(entry.owner);
    },
    discard: async (entry: OutboxEntry) => {
      await store.remove(key(entry));
      await removed(entry).catch(() => {});
      changed();
    },
  };
}
