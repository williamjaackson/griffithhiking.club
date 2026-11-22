import type { PhotoFile } from "../domain/photos";
let ready: Promise<IDBDatabase> | undefined;
function database() {
  return (ready ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("ghc-photo-outbox", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("photos");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
}
async function transaction<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("photos", mode);
    const request = work(tx.objectStore("photos"));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () =>
      reject(tx.error ?? new Error("Photo could not be saved."));
  });
}
export const photoFiles = {
  async get(owner: string, id: string): Promise<PhotoFile | null> {
    return (
      (await transaction("readonly", (store) => store.get(`${owner}/${id}`))) ??
      null
    );
  },
  async set(owner: string, id: string, value: PhotoFile) {
    await transaction("readwrite", (store) =>
      store.put(value, `${owner}/${id}`),
    );
  },
  async remove(owner: string, id: string) {
    await transaction("readwrite", (store) => store.delete(`${owner}/${id}`));
  },
  async clear(owner: string) {
    await transaction("readwrite", (store) =>
      store.delete(IDBKeyRange.bound(`${owner}/`, `${owner}/\uffff`)),
    );
  },
};
