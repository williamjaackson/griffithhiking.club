import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
test("attachment tray does not grow into the message area and keeps removal disabled during send", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ghc-attachment-"));
  const stubs = {
    "react/jsx-runtime": `export const jsx=(type,props)=>({type,props}),jsxs=jsx;`,
    "react-native": `export const Pressable='press',ScrollView='scroll',View='view',StyleSheet={create:x=>x};`,
    "./chat-photo": `export const ChatPhoto='photo';`,
    "./ui": `export const Icon='icon';`,
    "../theme": `export const colors={card:'white',forest:'green'};`,
  };
  try {
    await build({
      entryPoints: [resolve("src/components/chat-attachments.tsx")],
      outfile: join(dir, "tray.mjs"),
      bundle: true,
      format: "esm",
      platform: "node",
      jsx: "automatic",
      plugins: [
        {
          name: "native-boundaries",
          setup(b) {
            b.onResolve({ filter: /.*/ }, ({ path }) =>
              path in stubs ? { path, namespace: "stub" } : undefined,
            );
            b.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({
              contents: stubs[path],
              loader: "js",
            }));
          },
        },
      ],
    });
    const { ChatAttachments } = await import(join(dir, "tray.mjs"));
    const tree = ChatAttachments({
      photos: [
        { id: "photo", width: 100, height: 100, bytes: 10, previewBytes: 5 },
      ],
      disabled: true,
      onOpen() {},
      onRemove() {},
    });
    // Native ScrollView defaults to flexGrow:1; it splits spare height with messages.
    const style = { flexGrow: 1, flexShrink: 1, ...tree.props.style };
    assert.equal(
      style.flexGrow,
      0,
      "attachment tray must not take a share of the message area",
    );
    assert.ok(
      style.height >= 78 && style.height <= 100,
      "tray has only thumbnail/control height",
    );
    assert.equal(tree.props.children[0].props.children[1].props.disabled, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
