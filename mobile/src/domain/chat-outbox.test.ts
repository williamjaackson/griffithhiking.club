import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatOutbox, type OutboxEntry } from "./chat-outbox.ts";
function memory() {
  const values = new Map<string, string>();
  return {
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, value: string) => {
      values.set(key, value);
    },
    remove: async (key: string) => {
      values.delete(key);
    },
    list: async (prefix: string) =>
      [...values]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ key, value })),
  };
}
const entry = (id = "first", owner = "alice"): OutboxEntry => ({
  id,
  owner,
  channel: "event",
  body: "Hello",
  createdAt: "2026-11-17T00:00:00Z",
  reply: null,
  attempts: 0,
  state: "pending",
});
test("queued message survives restart and only disappears after acknowledgement", async () => {
  const store = memory();
  const first = createChatOutbox(
    store,
    async () => {
      throw new Error("offline");
    },
    () => true,
    () => {},
  );
  await first.enqueue(entry());
  await first.flush("alice");
  assert.equal((await first.entries("alice"))[0].state, "pending");
  const calls: string[] = [];
  const restarted = createChatOutbox(
    store,
    async (message) => {
      calls.push(message.id);
    },
    () => true,
    () => {},
  );
  await restarted.flush("alice");
  assert.deepEqual(calls, ["first"]);
  assert.equal((await restarted.entries("alice")).length, 0);
});
test("lost acknowledgement retries the same UUID without a second server message", async () => {
  const server = new Set<string>();
  let fail = true;
  const box = createChatOutbox(
    memory(),
    async (message) => {
      server.add(message.id);
      if (fail) throw new Error("lost response");
    },
    () => true,
    () => {},
  );
  await box.enqueue(entry());
  await box.flush("alice");
  fail = false;
  await box.flush("alice");
  assert.equal(server.size, 1);
  assert.equal((await box.entries("alice")).length, 0);
});
test("overlapping foreground and connection retries share a single sender", async () => {
  let sends = 0;
  const box = createChatOutbox(
    memory(),
    async () => {
      sends++;
      await new Promise((resolve) => setTimeout(resolve, 10));
    },
    () => true,
    () => {},
  );
  await box.enqueue(entry());
  await Promise.all([
    box.flush("alice"),
    box.flush("alice"),
    box.flush("alice"),
  ]);
  assert.equal(sends, 1);
});
test("withdrawn registration stops automatic retries and preserves the rejected text", async () => {
  let sends = 0;
  const box = createChatOutbox(
    memory(),
    async () => {
      sends++;
      throw { code: "42501", message: "You cannot post in this chat." };
    },
    () => true,
    () => {},
  );
  await box.enqueue(entry());
  await box.flush("alice");
  await box.flush("alice");
  assert.equal(sends, 1);
  assert.equal((await box.entries("alice"))[0].state, "failed");
  assert.equal((await box.entries("alice"))[0].body, "Hello");
});
test("one account cannot flush another account’s outbox", async () => {
  let owner = "alice",
    sends = 0;
  const box = createChatOutbox(
    memory(),
    async () => {
      sends++;
    },
    (id) => id === owner,
    () => {},
  );
  await box.enqueue(entry());
  owner = "bob";
  await box.flush("alice");
  assert.equal(sends, 0);
  await assert.rejects(box.enqueue(entry("other")), /Sign in again/);
});
test("network outage preserves send order and bounds retries", async () => {
  const calls: string[] = [];
  const box = createChatOutbox(
    memory(),
    async (message) => {
      calls.push(message.id);
      throw new Error("offline");
    },
    () => true,
    () => {},
  );
  await box.enqueue(entry());
  await box.enqueue({ ...entry("second"), createdAt: "2026-11-17T00:00:01Z" });
  for (let i = 0; i < 5; i++) await box.flush("alice");
  assert.deepEqual(calls, Array(5).fill("first"));
  assert.equal((await box.entries("alice"))[0].state, "failed");
});

test("messages queued during an in-flight send drain immediately in order", async () => {
  const sent: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const box = createChatOutbox(
    memory(),
    async (message) => {
      sent.push(message.id);
      if (message.id === "first") await gate;
    },
    () => true,
    () => {},
  );
  await box.enqueue(entry());
  const run = box.flush("alice");
  await new Promise((resolve) => setTimeout(resolve, 0));
  await box.enqueue({ ...entry("second"), createdAt: "2026-11-17T00:00:01Z" });
  release();
  await run;
  assert.deepEqual(sent, ["first", "second"]);
});

test("photo files survive failed uploads and restarts, then are cleaned only after acknowledgement", async () => {
  const store = memory();
  const photo = {
    id: "photo-1",
    width: 100,
    height: 80,
    bytes: 1000,
    previewBytes: 100,
  };
  const queued = { ...entry(), photos: [photo] };
  const removed: OutboxEntry[] = [];
  const cleanup = async (entry: OutboxEntry) => {
    removed.push(entry);
  };
  const first = createChatOutbox(
    store,
    async () => {
      throw new Error("lost upload acknowledgement");
    },
    () => true,
    () => {},
    cleanup,
  );
  await first.enqueue(queued);
  await first.flush("alice");
  assert.equal(removed.length, 0);
  const restarted = createChatOutbox(
    store,
    async (entry) => {
      assert.deepEqual(entry.photos, [photo]);
    },
    () => true,
    () => {},
    cleanup,
  );
  await restarted.flush("alice");
  assert.equal(removed.length, 1);
  assert.deepEqual(removed[0].photos, [photo]);
  assert.equal((await restarted.entries("alice")).length, 0);
});
test("discarding an unsent photo removes its local files", async () => {
  const removed: string[] = [];
  const box = createChatOutbox(
    memory(),
    async () => {},
    () => true,
    () => {},
    async (entry) => {
      removed.push(entry.id);
    },
  );
  await box.enqueue(entry());
  await box.discard(entry());
  assert.deepEqual(removed, ["first"]);
  assert.equal((await box.entries("alice")).length, 0);
});
