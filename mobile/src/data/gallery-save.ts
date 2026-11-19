import { Asset, requestPermissionsAsync } from "expo-media-library";
import { Directory, File, Paths } from "expo-file-system";
import { createDownloadResumable } from "expo-file-system/legacy";
import {
  galleryFormats,
  transferPhotos,
  type GalleryPhoto,
} from "../domain/gallery";
import { galleryUrl, requireGalleryOwner } from "./gallery";
export const gallerySaveLabel = "Save to Photos";
export async function saveGalleryPhotos(
  owner: string,
  photos: readonly GalleryPhoto[],
  completed: Set<string>,
  signal: AbortSignal,
  progress: (done: number, total: number) => void,
) {
  const permission = await requestPermissionsAsync(true, ["photo"]);
  if (!permission.granted)
    throw new Error("Allow saving photos in Settings, then try again.");
  await transferPhotos(
    photos,
    completed,
    signal,
    async (photo) => {
      await requireGalleryOwner(owner);
      signal.throwIfAborted();
      const url = await galleryUrl(photo.path, signal),
        dir = new Directory(Paths.cache, "gallery-downloads", owner);
      dir.create({ intermediates: true, idempotent: true });
      const file = new File(
        dir,
        `${photo.id}.${galleryFormats[photo.mimeType] ?? "jpg"}`,
      );
      if (file.exists) file.delete();
      const task = createDownloadResumable(url, file.uri),
        cancel = () => void task.cancelAsync().catch(() => {});
      signal.addEventListener("abort", cancel, { once: true });
      try {
        signal.throwIfAborted();
        const result = await task.downloadAsync();
        signal.throwIfAborted();
        if (!result || result.status !== 200 || file.size !== photo.bytes)
          throw new Error("Photo download was interrupted. Try again.");
        await requireGalleryOwner(owner);
        signal.throwIfAborted();
        await Asset.create(file.uri);
      } finally {
        signal.removeEventListener("abort", cancel);
        // Cleanup failure must not turn a successful Photos save into a duplicate retry.
        try {
          if (file.exists) file.delete();
        } catch {}
      }
    },
    progress,
  );
}
