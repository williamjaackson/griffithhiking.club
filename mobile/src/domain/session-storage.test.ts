import { test } from "node:test";
import assert from "node:assert/strict";
import { chunkedStorage, type KeyStore } from "./session-storage.ts";
function fixture() {
  const data = new Map<string, string>();
  let failing = false;
  const store: KeyStore = {
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => {
      if (failing && key.endsWith(".1")) throw new Error("disk full");
      assert.ok(Buffer.byteLength(value) < 2048);
      data.set(key, value);
    },
    removeItem: async (key) => {
      data.delete(key);
    },
  };
  return {
    data,
    storage: chunkedStorage(store),
    fail: () => {
      failing = true;
    },
  };
}
test("large Unicode sessions survive chunking, replacement and deletion", async () => {
  const { storage, data } = fixture();
  const value = JSON.stringify({
    token: "a".repeat(6000),
    name: "登山🌲".repeat(900),
  });
  await storage.setItem("auth", value);
  assert.equal(await storage.getItem("auth"), value);
  await storage.setItem("auth", "replacement");
  assert.equal(data.size, 2);
  await storage.removeItem("auth");
  assert.equal(await storage.getItem("auth"), null);
  assert.equal(data.size, 0);
});
test("a failed replacement preserves the last complete session", async () => {
  const { storage, fail, data } = fixture();
  await storage.setItem("auth", "original");
  fail();
  await assert.rejects(storage.setItem("auth", "b".repeat(1800)), /disk full/);
  assert.equal(await storage.getItem("auth"), "original");
  assert.equal(data.size, 2);
});
test("concurrent write/read/delete operations are serialized", async () => {
  const { storage } = fixture();
  const results = await Promise.all([
    storage.setItem("auth", "a".repeat(5000)),
    storage.getItem("auth"),
    storage.removeItem("auth"),
    storage.getItem("auth"),
  ]);
  assert.equal(results[1], "a".repeat(5000));
  assert.equal(results[3], null);
});

test("corrupt or incomplete sessions allow a fresh sign-in", async () => {
  const { storage, data } = fixture();
  data.set("auth", "corrupt");
  assert.equal(await storage.getItem("auth"), null);
  await storage.setItem("auth", "x".repeat(800));
  const manifest = JSON.parse(data.get("auth")!);
  data.delete(`auth.${manifest.version}.1`);
  assert.equal(await storage.getItem("auth"), null);
  assert.equal(data.size, 0);
  await storage.setItem("auth", "new-session");
  assert.equal(await storage.getItem("auth"), "new-session");
});
