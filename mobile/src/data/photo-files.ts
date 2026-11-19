import { Directory, File, Paths } from "expo-file-system";
import type { PhotoFile } from "../domain/photos";
const uuid = /^[a-f0-9-]{36}$/i;
function folder(owner: string) {
  if (!uuid.test(owner)) throw new Error("Invalid account.");
  return new Directory(Paths.document, "photo-outbox", owner);
}
function photo(owner: string, id: string) {
  if (!uuid.test(id)) throw new Error("Invalid photo.");
  return new File(folder(owner), `${id}.json`);
}
export const photoFiles = {
  async get(owner: string, id: string): Promise<PhotoFile | null> {
    const file = photo(owner, id);
    return file.exists ? JSON.parse(await file.text()) : null;
  },
  async set(owner: string, id: string, value: PhotoFile) {
    folder(owner).create({ intermediates: true, idempotent: true });
    photo(owner, id).write(JSON.stringify(value));
  },
  async remove(owner: string, id: string) {
    const file = photo(owner, id);
    if (file.exists) file.delete();
  },
  async clear(owner: string) {
    const directory = folder(owner);
    if (directory.exists) directory.delete();
  },
};
