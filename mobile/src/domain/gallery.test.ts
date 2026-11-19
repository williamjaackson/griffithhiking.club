import assert from "node:assert/strict";
import { test } from "node:test";
import {
  originalMime,
  validateOriginal,
  transferPhotos,
  photoTakenAt,
  sortGalleryPhotos,
  type GalleryPhoto,
} from "./gallery.ts";
import { originalZipParts } from "./original-zip.ts";
test("original selection preserves HEIC and large dimensions, rejecting unsupported originals instead of reducing quality", () => {
  assert.equal(originalMime("image/heic", "IMG.HEIC"), "image/heic");
  assert.equal(originalMime(undefined, "IMG.JPEG"), "image/jpeg");
  assert.doesNotThrow(() => validateOriginal(12_000_000, 8000, 6000));
  assert.throws(
    () => validateOriginal(52_428_801, 8000, 6000),
    /not be compressed/,
  );
  assert.throws(
    () => originalMime("image/svg+xml", "bad.svg"),
    /not supported/,
  );
});
test("save retry resumes unsaved originals only, after a mid-album network failure", async () => {
  const photos = [{ id: "1" }, { id: "2" }, { id: "3" }],
    done = new Set<string>(),
    calls: string[] = [];
  let fail = true;
  const save = async (p: { id: string }) => {
    calls.push(p.id);
    if (p.id === "2" && fail) throw new Error("offline");
  };
  await assert.rejects(
    transferPhotos(photos, done, new AbortController().signal, save, () => {}),
    /offline/,
  );
  assert.deepEqual([...done], ["1"]);
  fail = false;
  await transferPhotos(
    photos,
    done,
    new AbortController().signal,
    save,
    () => {},
  );
  assert.deepEqual(calls, ["1", "2", "2", "3"]);
  assert.equal(done.size, 3);
});
test("cancelling during a completed system Photos save records that success and does not start the next file", async () => {
  const run = new AbortController(),
    done = new Set<string>(),
    calls: string[] = [];
  await assert.rejects(
    transferPhotos(
      [{ id: "1" }, { id: "2" }],
      done,
      run.signal,
      async (p) => {
        calls.push(p.id);
        run.abort();
      },
      () => {},
    ),
  );
  assert.deepEqual([...done], ["1"]);
  assert.deepEqual(calls, ["1"]);
});
test("ZIP uses stored entries and preserves original file bytes and format", () => {
  const original = new Uint8Array([0, 255, 12, 16, 33, 0, 86, 255]),
    parts = originalZipParts([{ name: "original.heic", bytes: original }]);
  const data = Buffer.concat(parts.map((p) => Buffer.from(p)));
  assert.equal(data.readUInt32LE(0), 0x04034b50);
  assert.equal(data.readUInt16LE(8), 0, "no compression or image encoding");
  const n = data.readUInt16LE(26);
  assert.equal(data.subarray(30, 30 + n).toString(), "original.heic");
  assert.deepEqual(
    data.subarray(30 + n, 30 + n + original.length),
    Buffer.from(original),
  );
  assert.equal(data.readUInt32LE(data.length - 22), 0x06054b50);
});

test("capture time reads EXIF offsets, rejects invalid dates and falls back when absent", () => {
  assert.equal(
    photoTakenAt({
      DateTimeOriginal: "2026:11:15 09:30:00",
      OffsetTimeOriginal: "+10:00",
    }),
    "2026-11-14T23:30:00.000Z",
  );
  assert.equal(photoTakenAt({ DateTimeOriginal: "2026:02:30 09:30:00" }), null);
  assert.equal(photoTakenAt({ GPSDateStamp: "2026:11:15" }), null);
  assert.equal(photoTakenAt(null), null);
});
test("album chronology uses capture time, with upload fallback and stable ties, independently of publication order", () => {
  const photo = (
    id: string,
    seq: number,
    takenAt: string | null,
  ): GalleryPhoto => ({
    id,
    seq,
    takenAt,
    createdAt: "2026-11-18T00:00:00Z",
    eventId: "event",
    owner: null,
    path: "",
    previewPath: "",
    filename: "",
    mimeType: "image/jpeg",
    bytes: 1,
    width: 1,
    height: 1,
    canDelete: false,
  });
  const photos = [
    photo("late", 1, "2026-11-17T10:00:00Z"),
    photo("no-date", 2, null),
    photo("early", 3, "2026-11-17T08:00:00Z"),
    photo("tie", 4, "2026-11-17T08:00:00Z"),
  ];
  assert.deepEqual(
    sortGalleryPhotos(photos).map((p) => p.id),
    ["early", "tie", "late", "no-date"],
  );
  assert.equal(
    photos[0].id,
    "late",
    "sorting does not mutate publication data or cover selection",
  );
});
