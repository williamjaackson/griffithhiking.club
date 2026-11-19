import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeMessages, type ChatMessage } from "./chat.ts";
const message = (id: string, seq: number, body = id): ChatMessage => ({
  id,
  seq,
  body,
  author: null,
  system: false,
  createdAt: "2026-11-17T00:00:00Z",
  deleted: false,
  reactions: [],
});
test("reconnection deduplicates overlapping pages and keeps server sequence order", () => {
  const old = [message("b", 20), message("a", 10)];
  assert.deepEqual(
    mergeMessages(old, [message("c", 30), message("b", 20)]).map(
      (row) => row.id,
    ),
    ["c", "b", "a"],
  );
  assert.equal(old.length, 2);
});
test("fresh server deletion removes cached text and reactions", () => {
  const old = {
    ...message("a", 10, "Before deletion"),
    reactions: [{ emoji: "👍", count: 2, mine: true }],
  };
  const deleted = { ...message("a", 10, ""), deleted: true };
  assert.deepEqual(mergeMessages([old], [deleted]), [deleted]);
});
test("reaction removal replaces old counts instead of accumulating", () => {
  const reacted = {
    ...message("a", 10),
    reactions: [{ emoji: "👍", count: 1, mine: true }],
  };
  assert.deepEqual(
    mergeMessages([reacted], [message("a", 10)])[0].reactions,
    [],
  );
});
