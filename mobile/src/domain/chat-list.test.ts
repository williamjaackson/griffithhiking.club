import assert from "node:assert/strict";
import { test } from "node:test";
import { chatSections, visibleChatChannels } from "./chat-list.ts";
import type { ChatChannel } from "./chat.ts";
import type { OutboxEntry } from "./chat-outbox.ts";
const channel = (
  id: string,
  extra: Partial<ChatChannel> = {},
): ChatChannel => ({
  id,
  kind: "event",
  eventId: id,
  title: id,
  imageUrl: null,
  peer: null,
  canPost: true,
  canModerate: false,
  canSeeReads: true,
  cancelled: false,
  preview: null,
  updatedAt: "",
  unread: 0,
  ...extra,
});
test("only locked or cancelled event chats move to Old chats; unlocking restores them", () => {
  const news = channel("Announcements", { kind: "announcements" }),
    old = channel("Old walk", { locked: true }),
    cancelled = channel("Cancelled walk", { cancelled: true }),
    active = channel("New walk"),
    dm = channel("Friend", { kind: "dm" });
  assert.deepEqual(chatSections([news, old, cancelled, active, dm], ""), {
    active: [news, active, dm],
    old: [old, cancelled],
  });
  assert.deepEqual(chatSections([{ ...old, locked: false }], ""), {
    active: [{ ...old, locked: false }],
    old: [],
  });
  assert.deepEqual(chatSections([news, old, cancelled, active, dm], " old "), {
    active: [],
    old: [old],
  });
});
test("a hidden DM cannot be resurrected by an old pending message or add to unread badges", () => {
  const hidden = channel("dm", { kind: "dm", hidden: true, unread: 12 }),
    news = channel("news", { kind: "announcements", unread: 3 });
  const queued: OutboxEntry = {
    id: "message",
    owner: "member",
    channel: "dm",
    channelInfo: { ...hidden, hidden: false },
    body: "Queued",
    createdAt: "",
    attempts: 1,
    state: "pending",
    reply: null,
  };
  const visible = visibleChatChannels([news, hidden], [queued]);
  assert.deepEqual(visible, [news]);
  assert.equal(
    visible.reduce((n, c) => n + c.unread, 0),
    3,
  );
  assert.deepEqual(
    visibleChatChannels([news, { ...hidden, hidden: false }], [queued]),
    [news, { ...hidden, hidden: false }],
  );
});
test("a genuinely new unsent DM is visible and photo-only drafts get a preview", () => {
  const dm = channel("dm", { kind: "dm" });
  const queued: OutboxEntry = {
    id: "message",
    owner: "member",
    channel: "dm",
    channelInfo: dm,
    body: "",
    createdAt: "",
    attempts: 0,
    state: "pending",
    reply: null,
  };
  assert.equal(visibleChatChannels([], [queued])[0].preview, "Photo");
});
