import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { localAvatar } from "./avatar.ts";
const seed = "4ea9f543f00cbf6c7abcc4f562b1a118232a1dcf67cdd8a5125e9a92895fac8d";

test("a seed generates the complete Gaze avatar and every accessory without network access", () => {
  const previous = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error("Network disabled");
  };
  try {
    const avatar = localAvatar(seed)!;
    assert.ok(avatar.uri.startsWith("data:image/svg+xml"));
    for (const uri of Object.values(avatar.accessories))
      assert.ok(uri?.startsWith("data:image/svg+xml"));
    assert.equal(localAvatar(seed)?.uri, avatar.uri);
    assert.notEqual(localAvatar("f".repeat(64))?.uri, avatar.uri);
    assert.equal(localAvatar("email@example.test"), null);
    assert.equal(localAvatar("<svg onload=alert(1)>"), null);
  } finally {
    globalThis.fetch = previous;
  }
});

test("avatars and accessories regenerate identically after restart with no cache or structuredClone", () => {
  const module = new URL("./avatar.ts", import.meta.url).href;
  const output = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `delete globalThis.structuredClone; globalThis.fetch=()=>{throw Error('Offline')}; const {localAvatar}=await import(${JSON.stringify(module)}); process.stdout.write(JSON.stringify(localAvatar(${JSON.stringify(seed)})));`,
    ],
    { encoding: "utf8" },
  );
  assert.deepEqual(JSON.parse(output), localAvatar(seed));
});
