import type { GalleryPhoto } from "../domain/gallery";
import { galleryFormats } from "../domain/gallery";
import { originalZipParts } from "../domain/original-zip";
import { galleryUrl, requireGalleryOwner } from "./gallery";
export const gallerySaveLabel = "Download";
export async function saveGalleryPhotos(
  owner: string,
  photos: readonly GalleryPhoto[],
  completed: Set<string>,
  signal: AbortSignal,
  progress: (done: number, total: number) => void,
) {
  if (photos.reduce((sum, p) => sum + p.bytes, 0) > 200 * 1024 * 1024)
    throw new Error(
      "Download fewer photos at a time in this browser (200 MB maximum).",
    );
  const files: { name: string; bytes: Uint8Array }[] = [];
  progress(0, photos.length);
  for (const [i, p] of photos.entries()) {
    await requireGalleryOwner(owner);
    signal.throwIfAborted();
    const url = await galleryUrl(p.path, signal),
      response = await fetch(url, { signal });
    if (!response.ok) throw new Error("Photo unavailable. Try again.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== p.bytes)
      throw new Error("Photo download was interrupted. Try again.");
    files.push({
      name: `${String(i + 1).padStart(3, "0")}-${p.id}.${galleryFormats[p.mimeType]}`,
      bytes,
    });
    progress(i + 1, photos.length);
  }
  signal.throwIfAborted();
  await requireGalleryOwner(owner);
  const blob = new Blob(
      originalZipParts(files).map((part) => new Uint8Array(part).buffer),
      { type: "application/zip" },
    ),
    url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = "griffith-hiking-photos.zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  photos.forEach((p) => completed.add(p.id));
}
