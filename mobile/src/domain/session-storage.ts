// Supabase sessions can exceed a single native SecureStore entry's size limit.
// Publish a manifest only after every chunk is durable. Serialize all operations.
export interface KeyStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}
type Manifest = { version: string; count: number };
export function chunkedStorage(store: KeyStore): KeyStore {
  let queue = Promise.resolve();
  function serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(operation);
    queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  async function manifest(key: string): Promise<Manifest | null> {
    const raw = await store.getItem(key);
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as Manifest;
      if (
        typeof value?.version !== "string" ||
        !/^[a-z0-9-]+$/.test(value.version) ||
        !Number.isInteger(value.count) ||
        value.count < 1 ||
        value.count > 256
      )
        throw new Error("Invalid session manifest");
      return value;
    } catch {
      // Corrupt local data must require a fresh sign-in, not prevent one.
      // Storage I/O failures above still propagate (e.g. a locked keychain).
      await store.removeItem(key);
      return null;
    }
  }
  const part = (key: string, m: Manifest, i: number) =>
    `${key}.${m.version}.${i}`;
  async function clean(key: string, m: Manifest | null) {
    if (m)
      await Promise.all(
        Array.from({ length: m.count }, (_, i) =>
          store.removeItem(part(key, m, i)),
        ),
      );
  }
  return {
    getItem: (key) =>
      serial(async () => {
        const m = await manifest(key);
        if (!m) return null;
        const parts = await Promise.all(
          Array.from({ length: m.count }, (_, i) =>
            store.getItem(part(key, m, i)),
          ),
        );
        if (parts.some((p) => p === null)) {
          await store.removeItem(key);
          await clean(key, m);
          return null;
        }
        return parts.join("");
      }),
    setItem: (key, value) =>
      serial(async () => {
        // 400 Unicode code points fit below 2 KB even with non-ASCII profile names.
        const points = Array.from(value);
        const chunks: string[] = [];
        for (let i = 0; i < points.length; i += 400)
          chunks.push(points.slice(i, i + 400).join(""));
        if (!chunks.length) chunks.push("");
        if (chunks.length > 256)
          throw new Error("Sign-in session is too large to store securely.");
        const previous = await manifest(key);
        const next = {
          version: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
          count: chunks.length,
        };
        try {
          for (let i = 0; i < chunks.length; i++)
            await store.setItem(part(key, next, i), chunks[i]);
          await store.setItem(key, JSON.stringify(next));
        } catch (error) {
          await clean(key, next).catch(() => undefined);
          throw error;
        }
        // An old chunk cleanup failure must not invalidate the new session.
        await clean(key, previous).catch(() => undefined);
      }),
    removeItem: (key) =>
      serial(async () => {
        const previous = await manifest(key).catch(() => null);
        await store.removeItem(key);
        await clean(key, previous);
      }),
  };
}
