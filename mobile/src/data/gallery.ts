import {
  launchImageLibraryAsync,
  UIImagePickerPreferredAssetRepresentationMode,
} from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { randomUUID } from "expo-crypto";
import { database } from "./supabase";
import { localStore } from "./local-store";
import { galleryFiles } from "./gallery-files";
import {
  galleryBucket,
  photoTakenAt,
  sortGalleryPhotos,
  originalMime,
  validateOriginal,
  type GalleryUpload,
  type GalleryPage,
  type GalleryPhoto,
} from "../domain/gallery";
export async function requireGalleryOwner(owner: string) {
  const { data, error } = await database().auth.getSession();
  if (error) throw error;
  if (!data.session || data.session.user.id !== owner)
    throw new Error("Account changed. Sign in again.");
  return data.session.access_token;
}
const key = (p: GalleryUpload) => `${p.owner}/gallery/uploads/${p.id}`;
export async function pendingGalleryUploads(
  owner: string,
  eventId: string,
): Promise<GalleryUpload[]> {
  return (await localStore.list(`${owner}/gallery/uploads/`))
    .map((r) => JSON.parse(r.value) as GalleryUpload)
    .filter((p) => p.owner === owner && p.eventId === eventId);
}
export async function discardGalleryUpload(p: GalleryUpload) {
  await localStore.remove(key(p));
  await galleryFiles.remove(p).catch(() => {});
}
export async function clearGalleryData(owner: string) {
  await galleryFiles.clear(owner).catch(() => {});
  for (const row of await localStore.list(`${owner}/gallery/`))
    await localStore.remove(row.key);
}
export async function pickGalleryPhotos(owner: string, eventId: string) {
  const chosen = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    selectionLimit: 20,
    orderedSelection: true,
    allowsEditing: false,
    quality: 1,
    preferredAssetRepresentationMode:
      UIImagePickerPreferredAssetRepresentationMode.Current,
    shouldDownloadFromNetwork: true,
    base64: false,
    exif: true,
  });
  if (chosen.canceled) return;
  for (const asset of chosen.assets) {
    await requireGalleryOwner(owner);
    const mimeType = originalMime(asset.mimeType, asset.fileName ?? asset.uri),
      bytes = await galleryFiles.size(asset.uri, asset.file);
    validateOriginal(bytes, asset.width, asset.height);
    const context = ImageManipulator.manipulate(asset.uri, {
      maxWidth: 640,
      maxHeight: 640,
    });
    let rendered: Awaited<ReturnType<typeof context.renderAsync>> | undefined;
    try {
      context.resize(
        asset.width >= asset.height
          ? { width: Math.min(640, asset.width) }
          : { height: Math.min(640, asset.height) },
      );
      rendered = await context.renderAsync();
      const thumb = await rendered.saveAsync({
        format: SaveFormat.JPEG,
        compress: 0.8,
      });
      const previewBytes = await galleryFiles.size(thumb.uri);
      const photo: GalleryUpload = {
        id: randomUUID(),
        owner,
        eventId,
        filename: asset.fileName ?? `photo.${mimeType.split("/")[1]}`,
        mimeType,
        bytes,
        previewBytes,
        takenAt: photoTakenAt(asset.exif),
        width: asset.width,
        height: asset.height,
      };
      await galleryFiles.save(photo, asset.uri, thumb.uri, asset.file);
      try {
        await requireGalleryOwner(owner);
        await localStore.set(key(photo), JSON.stringify(photo));
      } catch (error) {
        await galleryFiles.remove(photo).catch(() => {});
        throw error;
      }
    } finally {
      rendered?.release();
      context.release();
    }
  }
}
async function uploadObject(
  owner: string,
  path: string,
  body: Blob,
  mime: string,
  signal: AbortSignal,
) {
  const token = await requireGalleryOwner(owner);
  signal.throwIfAborted();
  const response = await galleryFiles.fetch(
    `${process.env.EXPO_PUBLIC_SUPABASE_URL}/storage/v1/object/${galleryBucket}/${path}`,
    {
      method: "POST",
      body,
      signal,
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
        "Content-Type": mime,
        "Cache-Control": "max-age=60",
        "x-upsert": "false",
      },
    },
  );
  if (response.ok) return;
  const error = await response.json().catch(() => ({}));
  // Immutable UUID paths make retry after a lost response safe.
  if (
    response.status === 409 ||
    error.error === "Duplicate" ||
    error.message === "The resource already exists"
  )
    return;
  throw new Error(error.message ?? "Photo upload failed. Try again.");
}
export async function uploadGalleryPhoto(
  p: GalleryUpload,
  signal: AbortSignal,
) {
  await requireGalleryOwner(p.owner);
  signal.throwIfAborted();
  const prepared = await database()
    .rpc("gallery_prepare", {
      photo: p.id,
      event: p.eventId,
      file_name: p.filename,
      mime: p.mimeType,
      file_bytes: p.bytes,
      thumbnail_bytes: p.previewBytes,
      pixel_width: p.width,
      pixel_height: p.height,
      captured_at: p.takenAt ?? null,
    })
    .abortSignal(signal);
  if (prepared.error) throw prepared.error;
  if (!prepared.data.published) {
    const files = await galleryFiles.get(p);
    await uploadObject(
      p.owner,
      prepared.data.path,
      files.original,
      p.mimeType,
      signal,
    );
    await uploadObject(
      p.owner,
      prepared.data.previewPath,
      files.preview,
      "image/jpeg",
      signal,
    );
    await requireGalleryOwner(p.owner);
    signal.throwIfAborted();
    const result = await database()
      .rpc("gallery_publish", { photo: p.id })
      .abortSignal(signal);
    if (result.error) throw result.error;
  }
  await discardGalleryUpload(p);
}
export async function galleryUrl(path: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const { data, error } = await database()
    .storage.from(galleryBucket)
    .createSignedUrl(path, 60);
  if (error) throw error;
  signal?.throwIfAborted();
  return data.signedUrl;
}
export async function allGalleryPhotos(
  event: string,
  signal: AbortSignal,
): Promise<GalleryPage> {
  let after = 0,
    album: GalleryPage["album"] | undefined;
  const photos: GalleryPhoto[] = [];
  for (;;) {
    const { data, error } = await database()
      .rpc("gallery_album", { event, after_seq: after })
      .abortSignal(signal);
    if (error) throw error;
    album ??= data.album;
    const page = data.photos.filter((p) => p.seq <= album!.lastSeq);
    photos.push(...page);
    if (page.length < 100 || page.at(-1)!.seq >= album.lastSeq) break;
    const next = page.at(-1)!.seq;
    if (next <= after) throw new Error("Couldn’t load the album. Try again.");
    after = next;
  }
  return { album: album!, photos: sortGalleryPhotos(photos) };
}
