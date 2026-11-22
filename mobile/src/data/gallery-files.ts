import { Directory, File, Paths } from "expo-file-system";
import { fetch } from "expo/fetch";
import type { GalleryUpload } from "../domain/gallery";
import { galleryFormats } from "../domain/gallery";
const folder = (owner: string, id?: string) => {
  if (!/^[a-f0-9-]{36}$/i.test(owner) || (id && !/^[a-f0-9-]{36}$/i.test(id)))
    throw new Error("Invalid photo.");
  return new Directory(
    Paths.document,
    "gallery-uploads",
    owner,
    ...(id ? [id] : []),
  );
};
export const galleryFiles = {
  async save(
    photo: GalleryUpload,
    originalUri: string,
    previewUri: string,
    _webFile?: Blob,
  ) {
    const dir = folder(photo.owner, photo.id);
    dir.create({ intermediates: true, idempotent: true });
    try {
      await new File(originalUri).copy(
        new File(dir, "original." + galleryFormats[photo.mimeType]),
      );
      await new File(previewUri).copy(new File(dir, "preview.jpg"));
    } catch (error) {
      if (dir.exists) dir.delete();
      throw error;
    }
  },
  async get(photo: GalleryUpload) {
    const dir = folder(photo.owner, photo.id),
      original = new File(dir, "original." + galleryFormats[photo.mimeType]),
      preview = new File(dir, "preview.jpg");
    if (!original.exists || !preview.exists)
      throw new Error("Photo missing from this device. Choose it again.");
    return { original, preview, previewUri: preview.uri };
  },
  async remove(photo: GalleryUpload) {
    const dir = folder(photo.owner, photo.id);
    if (dir.exists) dir.delete();
  },
  async clear(owner: string) {
    const dir = folder(owner);
    if (dir.exists) dir.delete();
    const downloads = new Directory(Paths.cache, "gallery-downloads", owner);
    if (downloads.exists) downloads.delete();
  },
  async size(uri: string, _webFile?: Blob) {
    return new File(uri).size;
  },
  fetch,
};
