import assert from "node:assert/strict";
import { test } from "node:test";
import {
  notificationTarget,
  notificationIsCurrentScreen,
  eventNotificationChange,
} from "./notifications.ts";
import { hikeForm, hikeInput } from "./hike-form.ts";
import { upcomingEvents, type ClubEvent } from "./club.ts";
const memberId = "00000000-0000-4000-8000-000000000001";
const eventId = "00000000-0000-4000-8000-000000000002";
const data = {
  memberId,
  eventId,
  notificationId: "00000000-0000-4000-8000-000000000003",
  kind: "event_changed",
};
test("notification links are restricted to the signed-in recipient and allowlisted routes", () => {
  assert.deepEqual(notificationTarget(data, memberId, false), {
    pathname: "/events/[id]",
    params: { id: eventId },
  });
  assert.equal(notificationTarget(data, "another-account", true), null);
  assert.equal(
    notificationTarget(
      { ...data, eventId: "https://evil.test" },
      memberId,
      true,
    ),
    null,
  );
  assert.equal(
    notificationTarget({ ...data, kind: "unknown" }, memberId, true),
    null,
  );
  assert.equal(
    notificationTarget({ ...data, kind: "draft_created" }, memberId, false),
    null,
  );
  assert.deepEqual(
    notificationTarget({ ...data, kind: "draft_created" }, memberId, true),
    { pathname: "/admin/edit-hike", params: { id: eventId } },
  );
});
const input = hikeInput(
  { ...hikeForm(), title: "Club event", date: "25/11/2026", place: "Park" },
  "2026-11-17",
);
const event: ClubEvent = {
  ...input,
  id: eventId,
  organiser: null,
  registrationStatus: "none",
  detailsUnlocked: false,
  updatedAt: "2026-11-17T00:00:00Z",
  published: true,
};
test("confirmation matches the agreed public and private change audiences", () => {
  assert.deepEqual(
    eventNotificationChange(
      { ...input, title: "Typo fixed", difficulty: "hard", distance: "20 km" },
      event,
    ),
    { changed: false, includePending: false },
  );
  assert.deepEqual(
    eventNotificationChange({ ...input, timeLabel: "7 am" }, event),
    { changed: true, includePending: false },
  );
  assert.deepEqual(
    eventNotificationChange(
      { ...input, meetingPoint: "https://maps.example/test" },
      event,
    ),
    { changed: true, includePending: false },
  );
  assert.deepEqual(
    eventNotificationChange({ ...input, place: "Another park" }, event),
    { changed: true, includePending: true },
  );
  assert.deepEqual(
    eventNotificationChange(
      { ...input, start: "2026-11-26", timeLabel: "8 am" },
      event,
    ),
    { changed: true, includePending: true },
  );
  assert.deepEqual(
    eventNotificationChange(
      { ...input, place: "Another park" },
      { ...event, published: false },
    ),
    { changed: false, includePending: false },
  );
});
test("cancelled events leave upcoming listings but retain their detail record", () => {
  assert.equal(upcomingEvents([event], "2026-11-17").length, 1);
  assert.equal(
    upcomingEvents(
      [{ ...event, cancelledAt: "2026-11-17T01:00:00Z" }],
      "2026-11-17",
    ).length,
    0,
  );
});

test("chat pushes route only to the intended member’s conversation", () => {
  const channelId = "11111111-1111-4111-8111-111111111111";
  const notificationId = "22222222-2222-4222-8222-222222222222";
  const data = {
    kind: "chat_message",
    channelId,
    notificationId,
    memberId: "member",
  };
  assert.deepEqual(notificationTarget(data, "member", false), {
    pathname: "/chat/[id]",
    params: { id: channelId },
  });
  assert.equal(notificationTarget(data, "other", true), null);
  assert.equal(
    notificationTarget({ ...data, channelId: "../profile" }, "member", true),
    null,
  );
});

test("gallery notifications open only the recipient's album and suppress banners in that album", () => {
  for (const kind of ["gallery_photos", "gallery_contribution_reminder"]) {
    const payload = { ...data, kind };
    assert.deepEqual(notificationTarget(payload, memberId, false), {
      pathname: "/gallery/[id]",
      params: { id: eventId },
    });
    assert.equal(notificationTarget(payload, "other-account", true), null);
    assert.equal(
      notificationTarget({ ...payload, eventId: "../members" }, memberId, true),
      null,
    );
    assert.equal(
      notificationIsCurrentScreen(payload, memberId, `/gallery/${eventId}`),
      true,
    );
    assert.equal(
      notificationIsCurrentScreen(payload, memberId, `/events/${eventId}`),
      false,
    );
    assert.equal(
      notificationIsCurrentScreen(payload, memberId, "/gallery"),
      false,
    );
  }
});

test("moderation alerts open only the recipient admin's queue without an event", () => {
  const notice = {
    memberId,
    notificationId: data.notificationId,
    kind: "moderation_needed",
  };
  assert.deepEqual(notificationTarget(notice, memberId, true), {
    pathname: "/admin/moderation",
  });
  assert.equal(notificationTarget(notice, memberId, false), null);
  assert.equal(notificationTarget(notice, "another-account", true), null);
  assert.equal(
    notificationTarget(
      { ...notice, notificationId: "invalid" },
      memberId,
      true,
    ),
    null,
  );
});
