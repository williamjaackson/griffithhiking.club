import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
for (const scenario of ["success", "denied", "truncated", "cancelled"])
  test(`native originals save directly to Photos: ${scenario}`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "ghc-gallery-save-")),
      calls = [];
    let exists = false,
      size = 0;
    const run = new AbortController();
    globalThis.gallerySaveFixture = {
      calls,
      permission: scenario !== "denied",
      scenario,
      run,
      File: class {
        constructor(dir, name) {
          this.uri = "file:///cache/" + name;
        }
        get exists() {
          return exists;
        }
        get size() {
          return size;
        }
        delete() {
          exists = false;
          calls.push("delete temporary");
        }
      },
      Directory: class {
        create() {}
      },
      task(uri) {
        calls.push(["download", uri]);
        return {
          async downloadAsync() {
            exists = true;
            size = scenario === "truncated" ? 9 : 10;
            if (scenario === "cancelled") run.abort();
            return { status: 200 };
          },
          async cancelAsync() {
            calls.push("cancel network");
          },
        };
      },
    };
    const f = "globalThis.gallerySaveFixture",
      stubs = {
        "expo-media-library": `export const requestPermissionsAsync=async(...a)=>{${f}.calls.push(['permission',...a]);return {granted:${f}.permission}};export const Asset={create:async uri=>{${f}.calls.push(['Photos',uri]);return {id:'native'}}};`,
        "expo-file-system": `export const File=${f}.File,Directory=${f}.Directory,Paths={cache:'cache'};`,
        "expo-file-system/legacy": `export const createDownloadResumable=(_,uri)=>${f}.task(uri);`,
        "./gallery": `export const galleryUrl=async path=>{${f}.calls.push(['sign',path]);return 'https://test/original'};export const requireGalleryOwner=async()=>{};`,
      };
    try {
      await build({
        entryPoints: [resolve("src/data/gallery-save.ts")],
        outfile: join(dir, "save.mjs"),
        bundle: true,
        format: "esm",
        platform: "node",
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
      const { saveGalleryPhotos } = await import(join(dir, "save.mjs")),
        done = new Set(),
        task = saveGalleryPhotos(
          "alice",
          [
            {
              id: "photo",
              path: "original.heic",
              previewPath: "preview.jpg",
              mimeType: "image/heic",
              bytes: 10,
            },
          ],
          done,
          run.signal,
          () => {},
        );
      if (scenario === "success") {
        await task;
        assert.ok(
          calls.some(
            (c) =>
              Array.isArray(c) && c[0] === "Photos" && c[1].endsWith(".heic"),
          ),
        );
        assert.deepEqual([...done], ["photo"]);
      } else {
        await assert.rejects(task);
        assert.ok(!calls.some((c) => Array.isArray(c) && c[0] === "Photos"));
        assert.equal(done.size, 0);
      }
      assert.deepEqual(
        calls[0],
        ["permission", true, ["photo"]],
        "request add-only photo permission",
      );
      assert.equal(
        exists,
        false,
        "temporary original removed after success, failure or cancellation",
      );
      if (scenario === "denied")
        assert.equal(calls.length, 1, "no download without permission");
    } finally {
      delete globalThis.gallerySaveFixture;
      await rm(dir, { recursive: true, force: true });
    }
  });
