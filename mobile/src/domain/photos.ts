export type Photo = {
  id: string;
  width: number;
  height: number;
  path?: string;
  previewPath?: string;
};
export type PendingPhoto = Photo & { bytes: number; previewBytes: number };
export type PhotoFile = { image: string; preview: string };
export function decodePhoto(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
export function encodePhoto(value: Uint8Array): string {
  const chunks: string[] = [];
  for (let offset = 0; offset < value.length; offset += 8192)
    chunks.push(String.fromCharCode(...value.subarray(offset, offset + 8192)));
  return btoa(chunks.join(""));
}
// Discard EXIF (including GPS), IPTC and comments after the image is re-encoded.
export function stripPhotoMetadata(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8)
    throw new Error("This photo could not be prepared.");
  const parts = [bytes.slice(0, 2)];
  let cursor = 2;
  let ended = false;
  while (cursor < bytes.length) {
    if (bytes[cursor] !== 0xff)
      throw new Error("This photo could not be prepared.");
    const marker = bytes[cursor + 1];
    if (marker === 0xda || marker === 0xd9) {
      parts.push(bytes.slice(cursor));
      ended = true;
      break;
    }
    const length = bytes[cursor + 2] * 256 + bytes[cursor + 3];
    if (
      !Number.isFinite(length) ||
      length < 2 ||
      cursor + 2 + length > bytes.length
    )
      throw new Error("This photo could not be prepared.");
    if (![0xe1, 0xed, 0xfe].includes(marker))
      parts.push(bytes.slice(cursor, cursor + 2 + length));
    cursor += 2 + length;
  }
  if (!ended) throw new Error("This photo could not be prepared.");
  const result = new Uint8Array(
    parts.reduce((total, part) => total + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
