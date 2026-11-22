export const localStore = {
  async get(key: string): Promise<string | null> {
    return typeof localStorage === "undefined"
      ? null
      : localStorage.getItem(`ghc-offline:${key}`);
  },
  async set(key: string, value: string) {
    localStorage.setItem(`ghc-offline:${key}`, value);
  },
  async remove(key: string) {
    localStorage.removeItem(`ghc-offline:${key}`);
  },
  async list(prefix: string): Promise<{ key: string; value: string }[]> {
    if (typeof localStorage === "undefined") return [];
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(`ghc-offline:${prefix}`))
      .map((key) => ({
        key: key.slice(12),
        value: localStorage.getItem(key)!,
      }));
  },
};
