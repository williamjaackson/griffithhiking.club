import assert from "node:assert/strict";
import { test } from "node:test";
import { hikeForm, hikeInput, type HikeForm } from "./hike-form.ts";
import type { ClubEvent } from "./club.ts";
const organiser = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Test organiser",
  avatarSeed: "test",
  role: "manager" as const,
  isOfficer: false,
};
const form: HikeForm = {
  organiser,
  title: " Test hike ",
  date: "25/11/2026",
  endDate: "",
  place: " National park ",
  distance: "8,5",
  difficulty: "moderate",
  registrationMode: "approval",
  time: " 7 am ",
  meetingPoint: "https://maps.app.goo.gl/testPin",
};
test("a new event starts as a draft with the chosen registration mode", () => {
  const result = hikeInput(form, "2026-11-17");
  assert.equal(result.title, "Test hike");
  assert.equal(result.organiserId, organiser.id);
  assert.equal(result.start, "2026-11-25");
  assert.equal(result.distance, "8.5 km");
  assert.equal(result.registrationMode, "approval");
  assert.equal(result.meetingPoint, form.meetingPoint);
  assert.equal(result.timeLabel, "7 am");
  assert.equal(result.published, false);
  assert.equal(result.kind, "hike");
  assert.equal(result.description, "");
});
test("editing preserves fields outside the form and legacy values", () => {
  const existing: ClubEvent = {
    ...hikeInput(form, "2026-11-17"),
    organiser,
    id: "hike-1",
    updatedAt: "2026-11-17T00:00:00Z",
    registrationStatus: "none",
    detailsUnlocked: true,
    start: "2026-10-01",
    end: "2026-10-03",
    distance: "8–10 km",
    difficulty: null,
    meetingPoint: "Old car park",
    imageUrl: "https://example.com/photo.jpg",
    applyUrl: "https://example.com/form",
    detail: "Existing detail",
    description: "Existing description",
    published: false,
  };
  const draft = hikeForm(existing);
  assert.equal(draft.date, "01/10/2026");
  assert.equal(draft.time, existing.timeLabel);
  const edited = hikeInput(
    { ...draft, title: "Changed name" },
    "2026-11-17",
    existing,
  );
  const {
    id,
    updatedAt,
    registrationStatus,
    detailsUnlocked,
    organiser: existingOrganiser,
    ...expected
  } = existing;
  assert.deepEqual(edited, { ...expected, title: "Changed name" });
  assert.throws(() =>
    hikeInput({ ...draft, date: "02/10/2026" }, "2026-11-17", existing),
  );
  assert.throws(() =>
    hikeInput(
      { ...draft, meetingPoint: "javascript:alert(1)" },
      "2026-11-17",
      existing,
    ),
  );
  const changed = hikeInput(
    {
      ...draft,
      distance: "12",
      difficulty: "easy",
      meetingPoint: "https://maps.app.goo.gl/new",
    },
    "2026-11-17",
    existing,
  );
  assert.equal(changed.distance, "12 km");
  assert.equal(changed.difficulty, "easy");
  assert.equal(changed.meetingPoint, "https://maps.app.goo.gl/new");
});
test("hike publishing rejects invalid dates, distances, and unsafe links", () => {
  for (const change of [
    { date: "31/02/2026" },
    { date: "01/01/2026" },
    { distance: "-2" },
    { distance: "0" },
    { distance: "8km" },
    { title: " " },
    { place: "" },
    { meetingPoint: "javascript:alert(1)" },
  ]) {
    assert.throws(() => hikeInput({ ...form, ...change }, "2026-11-17"));
  }
});
test("unknown distance and meetup information are not fabricated", () => {
  const result = hikeInput(
    {
      ...form,
      distance: "",
      time: "",
      meetingPoint: "",
      registrationMode: "open",
    },
    "2026-11-17",
  );
  assert.equal(result.distance, "");
  assert.equal(result.timeLabel, "");
  assert.equal(result.meetingPoint, "");
  assert.equal(result.registrationMode, "open");
});

test("organiser selection round-trips and can be changed or cleared without storing profile details", () => {
  assert.equal(hikeForm().organiser, null);
  const changed = hikeInput(
    {
      ...form,
      organiser: { ...organiser, id: "00000000-0000-4000-8000-000000000002" },
    },
    "2026-11-17",
  );
  assert.equal(changed.organiserId, "00000000-0000-4000-8000-000000000002");
  assert.equal("organiser" in changed, false);
  assert.equal(
    hikeInput({ ...form, organiser: null }, "2026-11-17").organiserId,
    null,
  );
});

test("events need no trail facts and support an optional end date", () => {
  const event = hikeInput(
    { ...form, title: "AGM", distance: "", difficulty: null },
    "2026-11-17",
  );
  assert.equal(event.distance, "");
  assert.equal(event.difficulty, null);
  assert.equal(event.end, null);
  const trip = hikeInput(
    { ...form, difficulty: null, distance: "", endDate: "27/11/2026" },
    "2026-11-17",
  );
  assert.equal(trip.end, "2026-11-27");
  assert.equal(trip.difficulty, null);
  for (const endDate of ["24/11/2026", "31/11/2026", "bad date"]) {
    assert.throws(() => hikeInput({ ...form, endDate }, "2026-11-17"));
  }
});

test("editing a published event keeps it published", () => {
  const existing: ClubEvent = {
    ...hikeInput(form, "2026-11-17"),
    organiser,
    id: "event-1",
    updatedAt: "2026-11-17T00:00:00Z",
    registrationStatus: "confirmed",
    detailsUnlocked: true,
    published: true,
  };
  const result = hikeInput(
    { ...hikeForm(existing), title: "Updated event" },
    "2026-11-17",
    existing,
  );
  assert.equal(result.published, true);
  assert.equal(result.title, "Updated event");
});
