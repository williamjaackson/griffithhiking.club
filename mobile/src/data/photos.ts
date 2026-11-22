import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchImageLibraryAsync } from "expo-image-picker";
import { randomUUID } from "expo-crypto";
import {
  decodePhoto,
  encodePhoto,
  stripPhotoMetadata,
  type PendingPhoto,
} from "../domain/photos";
import { photoFiles } from "./photo-files";
import { database } from "./supabase";

export async function pickPhotos(
  owner: string,
  limit: number,
): Promise<PendingPhoto[]> {
  const chosen = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    selectionLimit: limit,
    orderedSelection: true,
    exif: false,
  });
  if (chosen.canceled) return [];
  const result: PendingPhoto[] = [];
  try {
    for (const asset of chosen.assets.slice(0, limit)) {
      const context = ImageManipulator.manipulate(asset.uri, {
        maxWidth: 2048,
        maxHeight: 2048,
      });
      if (Math.max(asset.width, asset.height) > 2048)
        context.resize(
          asset.width >= asset.height ? { width: 2048 } : { height: 2048 },
        );
      const rendered = await context.renderAsync();
      const image = await rendered.saveAsync({
        format: SaveFormat.JPEG,
        compress: 0.78,
        base64: true,
      });
      const thumbContext = ImageManipulator.manipulate(image.uri);
      thumbContext.resize(
        image.width >= image.height
          ? { width: Math.min(480, image.width) }
          : { height: Math.min(480, image.height) },
      );
      const thumbRendered = await thumbContext.renderAsync();
      const preview = await thumbRendered.saveAsync({
        format: SaveFormat.JPEG,
        compress: 0.65,
        base64: true,
      });
      if (!image.base64 || !preview.base64)
        throw new Error("This photo could not be prepared.");
      const full = stripPhotoMetadata(decodePhoto(image.base64)),
        small = stripPhotoMetadata(decodePhoto(preview.base64));
      if (full.length > 3145728 || small.length > 524288)
        throw new Error("Choose a smaller photo.");
      const photo = {
        id: randomUUID(),
        width: image.width,
        height: image.height,
        bytes: full.length,
        previewBytes: small.length,
      };
      await photoFiles.set(owner, photo.id, {
        image: encodePhoto(full),
        preview: encodePhoto(small),
      });
      result.push(photo);
      rendered.release();
      context.release();
      thumbRendered.release();
      thumbContext.release();
    }
    return result;
  } catch (error) {
    await Promise.all(
      result.map((photo) => photoFiles.remove(owner, photo.id)),
    );
    throw error;
  }
}
export async function uploadPhoto(
  owner: string,
  channel: string,
  photo: PendingPhoto,
) {
  const { data, error } = await database()
    .rpc("chat_prepare_photo", {
      photo_id: photo.id,
      channel,
      pixel_width: photo.width,
      pixel_height: photo.height,
      file_bytes: photo.bytes,
      thumbnail_bytes: photo.previewBytes,
    })
    .abortSignal(AbortSignal.timeout(12000));
  if (error) throw error;
  if (data.attached) return;
  const file = await photoFiles.get(owner, photo.id);
  if (!file)
    throw {
      code: "22023",
      message:
        "Photo missing from this device. Remove this message and attach it again.",
    };
  for (const [path, encoded] of [
    [data.path!, file.image],
    [data.previewPath!, file.preview],
  ] as const) {
    const result = await uploadWithTimeout(
      database()
        .storage.from("club-photos")
        .upload(path, decodePhoto(encoded).buffer, {
          contentType: "image/jpeg",
          cacheControl: "60",
          upsert: false,
        }),
    );
    // The previous attempt may have completed before its acknowledgement arrived.
    if (
      result.error &&
      !["409", "Duplicate"].includes(result.error.statusCode ?? "") &&
      result.error.message !== "The resource already exists"
    )
      throw result.error;
  }
}

async function uploadWithTimeout<T>(upload: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      upload,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Photo upload timed out.")),
          45000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
