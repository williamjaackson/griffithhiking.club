import assert from "node:assert/strict";
import { test } from "node:test";
import { decodePhoto, encodePhoto, stripPhotoMetadata } from "./photos.ts";

test("JPEG preparation removes location/EXIF, IPTC and comments without altering compressed pixels", () => {
  const header = [255, 216];
  const app0 = [255, 224, 0, 4, 10, 11];
  const exif = [255, 225, 0, 5, 1, 2, 3];
  const iptc = [255, 237, 0, 3, 4];
  const comment = [255, 254, 0, 3, 5];
  const scan = [255, 218, 0, 2, 12, 255, 0, 13, 255, 217];
  assert.deepEqual(
    [
      ...stripPhotoMetadata(
        Uint8Array.from([
          ...header,
          ...app0,
          ...exif,
          ...iptc,
          ...comment,
          ...scan,
        ]),
      ),
    ],
    [...header, ...app0, ...scan],
  );
});
test("truncated or non-JPEG uploads fail preparation", () => {
  for (const bytes of [
    [],
    [1, 2, 3],
    [255, 216],
    [255, 216, 255, 225],
    [255, 216, 255, 225, 0, 10, 1],
  ])
    assert.throws(
      () => stripPhotoMetadata(Uint8Array.from(bytes)),
      /could not be prepared/,
    );
});
test("disk encoding round-trips full binary photos across chunk boundaries", () => {
  const bytes = Uint8Array.from({ length: 35000 }, (_, i) => i % 256);
  assert.deepEqual(decodePhoto(encodePhoto(bytes)), bytes);
});
