import assert from "node:assert/strict";
import { test } from "node:test";
import {
  sendDeliveries,
  checkReceipts,
} from "../../supabase/functions/push-notifications/worker.ts";
const delivery = {
  id: "d1",
  lease: "lease1",
  to: "ExpoPushToken[test]",
  title: "Event tomorrow",
  body: "Check the event.",
  ttl: 600,
  data: {
    notificationId: "n1",
    memberId: "m1",
    eventId: "e1",
    kind: "event_reminder",
  },
};
const response = (data) =>
  new Response(JSON.stringify({ data }), { status: 200 });
test("push tickets are recorded per device and private details are absent from payload", async () => {
  const results = [];
  await sendDeliveries(
    [delivery, { ...delivery, id: "d2" }],
    async (...args) => {
      results.push(args);
    },
    async (url, init) => {
      assert.equal(url, "https://exp.host/--/api/v2/push/send");
      const body = JSON.parse(init.body);
      assert.equal(body.length, 2);
      assert.equal(body[0].ttl, 600);
      assert.equal(body[0].channelId, "events");
      assert.equal(body[0].badge, undefined);
      return response([
        { status: "ok", id: "ticket1" },
        { status: "error", details: { error: "DeviceNotRegistered" } },
      ]);
    },
  );
  assert.deepEqual(results, [
    ["d1", "lease1", "ticket", "ticket1", null],
    ["d2", "lease1", "failed", null, "DeviceNotRegistered"],
  ]);
});
test("transport failures retry without claiming success", async () => {
  const results = [];
  await sendDeliveries(
    [delivery],
    async (...args) => {
      results.push(args);
    },
    async () => {
      throw new Error("Network unavailable");
    },
  );
  assert.equal(results[0][2], "retry");
});
test("rate-limited tickets retry and bad credentials fail visibly in operations state", async () => {
  const results = [];
  await sendDeliveries(
    [delivery, { ...delivery, id: "d2" }],
    async (...args) => {
      results.push(args);
    },
    async () =>
      response([
        { status: "error", details: { error: "MessageRateExceeded" } },
        { status: "error", details: { error: "InvalidCredentials" } },
      ]),
  );
  assert.equal(results[0][2], "retry");
  assert.equal(results[1][2], "failed");
  assert.equal(results[1][4], "InvalidCredentials");
});
test("missing delivery receipts are rechecked without resending accepted messages", async () => {
  const results = [];
  const receipts = [
    { id: "d1", lease: "r1", ticketId: "ticket1" },
    { id: "d2", lease: "r2", ticketId: "ticket2" },
  ];
  await checkReceipts(
    receipts,
    async (...args) => {
      results.push(args);
    },
    async () => response({ ticket1: { status: "ok" } }),
  );
  assert.deepEqual(results, [
    ["d1", "r1", "sent", null, null],
    ["d2", "r2", "receipt_retry", null, null],
  ]);
});
test("receipt token errors invalidate devices and receipt outages only retry the check", async () => {
  const results = [];
  const receipts = [{ id: "d1", lease: "r1", ticketId: "ticket1" }];
  await checkReceipts(
    receipts,
    async (...args) => {
      results.push(args);
    },
    async () =>
      response({
        ticket1: { status: "error", details: { error: "DeviceNotRegistered" } },
      }),
  );
  assert.deepEqual(results[0], [
    "d1",
    "r1",
    "failed",
    null,
    "DeviceNotRegistered",
  ]);
  await checkReceipts(
    receipts,
    async (...args) => {
      results.push(args);
    },
    async () => new Response("", { status: 503 }),
  );
  assert.equal(results[1][2], "receipt_retry");
});

test("related pushes group and replace prior alerts, with quiet gallery delivery", async () => {
  const results = [];
  await sendDeliveries(
    [
      {
        ...delivery,
        threadId: "chat-group",
        collapseId: "chat-collapse",
        data: { ...delivery.data, kind: "chat_message", channelId: "chat" },
      },
      {
        ...delivery,
        id: "photos",
        threadId: "album-group",
        collapseId: "album-collapse",
        data: { ...delivery.data, kind: "gallery_photos" },
      },
      {
        ...delivery,
        id: "reminder",
        threadId: "album-group",
        collapseId: "reminder-collapse",
        data: { ...delivery.data, kind: "gallery_contribution_reminder" },
      },
      {
        ...delivery,
        id: "cancel",
        threadId: "event-group",
        collapseId: "cancel-collapse",
        data: { ...delivery.data, kind: "event_cancelled" },
      },
    ],
    async (...args) => results.push(args),
    async (_, init) => {
      const payload = JSON.parse(init.body);
      assert.equal(payload[0].threadId, "chat-group");
      assert.equal(payload[0].tag, "chat-collapse");
      assert.equal(payload[0].collapseId, "chat-collapse");
      assert.equal(payload[0].channelId, "chats");
      assert.equal(payload[0].sound, "default");
      assert.equal(payload[1].channelId, "gallery");
      assert.equal(payload[1].threadId, payload[2].threadId);
      assert.equal(payload[1].sound, undefined);
      assert.equal(payload[1].priority, "normal");
      assert.equal(payload[3].priority, "high");
      assert.notEqual(payload[3].collapseId, payload[1].collapseId);
      assert.equal(
        payload[1].richContent,
        undefined,
        "no private image URLs sent to lockscreen providers",
      );
      return response(
        payload.map((_, i) => ({ status: "ok", id: `ticket-${i}` })),
      );
    },
  );
  assert.equal(results.length, 4);
});
