import type { MemberSummary } from "./club.ts";
export const galleryBucket = "event-gallery";
export const galleryOriginalLimit = 50 * 1024 * 1024;
export const galleryFormats: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};
export type GalleryPhoto = {
  id: string;
  eventId: string;
  owner: MemberSummary | null;
  path: string;
  previewPath: string;
  filename: string;
  mimeType: string;
  bytes: number;
  width: number;
  height: number;
  createdAt: string;
  takenAt?: string | null;
  seq: number;
  canDelete: boolean;
};
export type GalleryAlbum = {
  id: string;
  title: string;
  date: string;
  count: number;
  lastSeq: number;
  canSetCover: boolean;
  cover: GalleryPhoto | null;
};
export type GalleryPage = { album: GalleryAlbum; photos: GalleryPhoto[] };
export type GalleryUpload = {
  id: string;
  owner: string;
  eventId: string;
  filename: string;
  mimeType: string;
  bytes: number;
  previewBytes: number;
  takenAt?: string | null;
  width: number;
  height: number;
};
export function originalMime(mime: string | undefined, name: string) {
  const normalized = mime === "image/jpg" ? "image/jpeg" : mime?.toLowerCase();
  if (normalized && galleryFormats[normalized]) return normalized;
  const ext = name.split(".").pop()?.toLowerCase();
  const found = Object.entries(galleryFormats).find(
    ([, extension]) =>
      extension === ext || (ext === "jpeg" && extension === "jpg"),
  );
  if (!found)
    throw new Error(
      "This photo format is not supported. Choose JPEG, PNG, HEIC, HEIF, WebP, GIF or AVIF.",
    );
  return found[0];
}
export function validateOriginal(bytes: number, width: number, height: number) {
  if (
    !Number.isSafeInteger(bytes) ||
    bytes <= 0 ||
    bytes > galleryOriginalLimit
  )
    throw new Error(
      "Photos must be under 50 MB. The original will not be compressed.",
    );
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 65535 ||
    height > 65535
  )
    throw new Error("This photo could not be read.");
}
// Each successful item is recorded before checking cancellation, including a save
// that completed while Cancel was pressed. Retrying never repeats completed items.
export async function transferPhotos<T extends { id: string }>(
  items: readonly T[],
  completed: Set<string>,
  signal: AbortSignal,
  transfer: (item: T) => Promise<void>,
  progress: (done: number, total: number) => void,
) {
  progress(items.filter((p) => completed.has(p.id)).length, items.length);
  for (const item of items) {
    if (completed.has(item.id)) continue;
    signal.throwIfAborted();
    await transfer(item);
    completed.add(item.id);
    progress(items.filter((p) => completed.has(p.id)).length, items.length);
  }
}

// Only retain the capture timestamp, not the rest of the camera/GPS metadata.
export function photoTakenAt(
  exif: Record<string, unknown> | null | undefined,
): string | null {
  if (!exif) return null;
  for (const [dateKey, offsetKey] of [
    ["DateTimeOriginal", "OffsetTimeOriginal"],
    ["DateTimeDigitized", "OffsetTimeDigitized"],
    ["DateTime", "OffsetTime"],
  ]) {
    const value = exif[dateKey];
    if (typeof value !== "string") continue;
    const match =
      /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(
        value.trim(),
      );
    if (!match) continue;
    const [, y, m, d, h, minute, second] = match;
    const wall = `${y}-${m}-${d}T${h}:${minute}:${second}`;
    const check = new Date(wall + "Z");
    if (
      !Number.isFinite(check.getTime()) ||
      check.toISOString().slice(0, 19) !== wall ||
      +y < 1900
    )
      continue;
    const offset = exif[offsetKey];
    // Without an EXIF offset, interpret the camera's wall clock in the device timezone.
    const date = new Date(
      wall +
        (typeof offset === "string" && /^[+-](0\d|1[0-4]):[0-5]\d$/.test(offset)
          ? offset
          : ""),
    );
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  return null;
}
export function sortGalleryPhotos(
  photos: readonly GalleryPhoto[],
): GalleryPhoto[] {
  return [...photos].sort(
    (a, b) =>
      Date.parse(a.takenAt ?? a.createdAt) -
        Date.parse(b.takenAt ?? b.createdAt) || a.seq - b.seq,
  );
}
