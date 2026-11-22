import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clubToday,
  normalizePhone,
  normalizeAustralianMobile,
  httpsUrl,
  isRealDate,
  membershipStatus,
  upcomingEvents,
  type ClubEvent,
  type Member,
} from "./club.ts";

const member: Member = {
  avatarSeed: null,
  id: "member",
  name: "Alex",
  phone: "",
  number: "123",
  status: "active",
  validUntil: "2026-12-31",
  isOfficer: false,
  role: "default",
};

test("membership expires after its final Brisbane calendar day", () => {
  assert.equal(membershipStatus(member, "2026-12-31"), "active");
  assert.equal(membershipStatus(member, "2027-01-01"), "expired");
  assert.equal(
    membershipStatus({ ...member, status: "revoked" }, "2026-11-01"),
    "revoked",
  );
  assert.equal(
    membershipStatus({ ...member, status: "pending" }, "2027-01-01"),
    "pending",
  );
  assert.equal(
    membershipStatus({ ...member, validUntil: null }, "2026-11-01"),
    "active",
  );
});

test("calendar boundaries use Brisbane and reject impossible dates", () => {
  assert.equal(clubToday(new Date("2026-11-16T15:00:00Z")), "2026-11-17");
  assert.equal(isRealDate("2026-02-29"), false);
  assert.equal(isRealDate("2028-02-29"), true);
  assert.equal(isRealDate("2026-13-01"), false);
});

test("published multi-day events stay visible until their final day", () => {
  const event: ClubEvent = {
    organiser: null,
    id: "trip",
    title: "Trip",
    start: "2026-11-15",
    end: "2026-11-17",
    place: "Park",
    detail: "",
    description: "",
    kind: "trip",
    difficulty: null,
    registrationMode: "open",
    registrationStatus: "none",
    detailsUnlocked: false,
    meetingPoint: "",
    timeLabel: "",
    distance: "",
    imageUrl: null,
    applyUrl: null,
    published: true,
    updatedAt: "2026-11-01T00:00:00Z",
  };
  assert.equal(upcomingEvents([event], "2026-11-17").length, 1);
  const lastSecond = clubToday(new Date("2026-11-17T13:59:59.999Z"));
  const nextDay = clubToday(new Date("2026-11-17T14:00:00Z"));
  for (const item of [event, { ...event, start: "2026-11-17", end: null }]) {
    assert.equal(
      upcomingEvents([item], lastSecond).length,
      1,
      "visible until 23:59:59 Brisbane on final date",
    );
    assert.equal(
      upcomingEvents([item], nextDay).length,
      0,
      "removed at midnight the following day",
    );
  }
  assert.equal(upcomingEvents([event], "2026-11-18").length, 0);
  assert.equal(
    upcomingEvents([{ ...event, published: false }], "2026-11-16").length,
    0,
  );
});

test("phone collection normalizes Australian mobiles without claiming verification", () => {
  assert.equal(normalizePhone("0412 345 678"), "+61412345678");
  assert.equal(normalizePhone("+44 (7700) 900-123"), "+447700900123");
  assert.throws(() => normalizePhone("123"), /country code/);
  assert.throws(() => normalizePhone("+000123456"), /country code/);
});

test("Australian onboarding accepts local mobiles and international autofill", () => {
  assert.equal(normalizeAustralianMobile("0412 345 678"), "+61412345678");
  assert.equal(normalizeAustralianMobile("+61 412 345 678"), "+61412345678");
  for (const phone of [
    "04",
    "041234567",
    "04123456789",
    "02 1234 5678",
    "+44 7700 900123",
  ])
    assert.throws(() => normalizeAustralianMobile(phone), /starting with 04/);
  assert.equal(normalizePhone("+44 7700 900123"), "+447700900123");
});

test("external links must be HTTPS without embedded credentials", () => {
  assert.equal(httpsUrl(""), null);
  assert.equal(
    httpsUrl("https://example.org/registration"),
    "https://example.org/registration",
  );
  for (const url of [
    "javascript:alert(1)",
    "file:///private",
    "http://example.org",
    "https://name:secret@example.org",
  ])
    assert.throws(() => httpsUrl(url));
});
