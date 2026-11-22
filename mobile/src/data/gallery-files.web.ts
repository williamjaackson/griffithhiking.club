import type { GalleryUpload } from "../domain/gallery";
let ready: Promise<IDBDatabase> | undefined;
function db() {
  return (ready ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("ghc-gallery-uploads", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("photos");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}
async function transact<T>(
  mode: IDBTransactionMode,
  work: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction("photos", mode),
      r = work(tx.objectStore("photos"));
    tx.oncomplete = () => resolve(r.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () =>
      reject(tx.error ?? new Error("Photo storage interrupted."));
  });
}
const urls = new Map<string, string>();
export const galleryFiles = {
  async save(
    photo: GalleryUpload,
    originalUri: string,
    previewUri: string,
    webFile?: Blob,
  ) {
    const original = webFile ?? (await (await fetch(originalUri)).blob()),
      preview = await (await fetch(previewUri)).blob();
    await transact("readwrite", (s) =>
      s.put({ original, preview }, photo.owner + "/" + photo.id),
    );
  },
  async get(
    photo: GalleryUpload,
  ): Promise<{ original: Blob; preview: Blob; previewUri: string }> {
    const key = photo.owner + "/" + photo.id,
      result = await transact<{ original: Blob; preview: Blob } | undefined>(
        "readonly",
        (s) => s.get(key),
      );
    if (!result)
      throw new Error("Photo missing from this browser. Choose it again.");
    if (!urls.has(key)) urls.set(key, URL.createObjectURL(result.preview));
    return { ...result, previewUri: urls.get(key)! };
  },
  async remove(photo: GalleryUpload) {
    const key = photo.owner + "/" + photo.id;
    await transact("readwrite", (s) => s.delete(key));
    if (urls.has(key)) URL.revokeObjectURL(urls.get(key)!);
    urls.delete(key);
  },
  async clear(owner: string) {
    await transact("readwrite", (s) =>
      s.delete(IDBKeyRange.bound(owner + "/", owner + "/\uffff")),
    );
    for (const [key, url] of urls)
      if (key.startsWith(owner + "/")) {
        URL.revokeObjectURL(url);
        urls.delete(key);
      }
  },
  async size(uri: string, webFile?: Blob) {
    return (webFile ?? (await (await fetch(uri)).blob())).size;
  },
  fetch,
};
