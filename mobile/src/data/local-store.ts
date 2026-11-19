import * as SQLite from "expo-sqlite";
let ready: Promise<SQLite.SQLiteDatabase> | undefined;
function database() {
  return (ready ??= (async () => {
    const db = await SQLite.openDatabaseAsync("ghc-offline.db");
    await db.execAsync(
      "PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS local_records (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);",
    );
    return db;
  })());
}
export const localStore = {
  async get(key: string): Promise<string | null> {
    return (
      (
        await (
          await database()
        ).getFirstAsync<{ value: string }>(
          "SELECT value FROM local_records WHERE key = ?",
          key,
        )
      )?.value ?? null
    );
  },
  async set(key: string, value: string) {
    await (
      await database()
    ).runAsync(
      "INSERT INTO local_records(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      key,
      value,
    );
  },
  async remove(key: string) {
    await (
      await database()
    ).runAsync("DELETE FROM local_records WHERE key = ?", key);
  },
  async list(prefix: string): Promise<{ key: string; value: string }[]> {
    return (await database()).getAllAsync(
      "SELECT key,value FROM local_records WHERE substr(key,1,?) = ? ORDER BY key",
      prefix.length,
      prefix,
    );
  },
};
