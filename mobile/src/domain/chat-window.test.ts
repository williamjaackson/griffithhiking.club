import assert from "node:assert/strict";
import { test } from "node:test";
import { refreshMessageRange } from "./chat-window.ts";
import type { ChatMessage, ChatHistory } from "./chat.ts";
const message = (seq: number): ChatMessage => ({
  id: String(seq),
  seq,
  body: String(seq),
  author: null,
  system: false,
  createdAt: "2026-11-17T00:00:00Z",
  deleted: false,
  reactions: [],
});
const history = (messages: ChatMessage[]): ChatHistory => ({
  channel: {
    id: "group",
    kind: "event",
    eventId: "event",
    title: "Event",
    imageUrl: null,
    peer: null,
    canPost: true,
    canModerate: false,
    canSeeReads: true,
    cancelled: false,
    preview: null,
    updatedAt: "",
    unread: 0,
  },
  messages,
  lastRead: 0,
});
const range = (top: number, bottom: number) =>
  Array.from({ length: top - bottom + 1 }, (_, i) => message(top - i));
test("refreshing an old jump stays in its contiguous range and picks up deletions", async () => {
  const calls: (number | undefined)[] = [];
  const source = range(1000, 1).map((m) =>
    m.seq === 135 ? { ...m, body: "", deleted: true } : m,
  );
  const result = await refreshMessageRange(
    async (before) => {
      calls.push(before);
      return history(
        source
          .filter((m) => before === undefined || m.seq < before)
          .slice(0, 50),
      );
    },
    history(range(180, 81)),
    true,
    () => true,
  );
  assert.deepEqual(calls, [181, 131]);
  assert.deepEqual(
    result?.data.messages.map((m) => m.seq),
    range(180, 81).map((m) => m.seq),
  );
  assert.equal(result?.data.messages.find((m) => m.seq === 135)?.deleted, true);
  assert.equal(result?.hasOlder, true);
});
test("normal refresh reaches newly arrived messages without dropping loaded older pages", async () => {
  const source = range(210, 1);
  const result = await refreshMessageRange(
    async (before) =>
      history(
        source
          .filter((m) => before === undefined || m.seq < before)
          .slice(0, 50),
      ),
    history(range(180, 81)),
    false,
    () => true,
  );
  assert.equal(result?.data.messages[0].seq, 210);
  assert.ok(result!.data.messages.some((m) => m.seq === 81));
  assert.ok(
    result!.data.messages.every(
      (m, i, all) => i === 0 || all[i - 1].seq === m.seq + 1,
    ),
  );
});
test("navigation cancels stale range responses before a second page", async () => {
  let active = true,
    calls = 0;
  const result = await refreshMessageRange(
    async () => {
      calls++;
      active = false;
      return history(range(180, 131));
    },
    history(range(180, 81)),
    true,
    () => active,
  );
  assert.equal(result, null);
  assert.equal(calls, 1);
});
test("pagination stops at the beginning and rejects a non-advancing response", async () => {
  const result = await refreshMessageRange(
    async () => history(range(20, 1)),
    null,
    false,
    () => true,
  );
  assert.equal(result?.hasOlder, false);
  await assert.rejects(
    refreshMessageRange(
      async () => history(range(100, 51)),
      history(range(100, 1)),
      true,
      () => true,
    ),
    /did not advance/,
  );
});
