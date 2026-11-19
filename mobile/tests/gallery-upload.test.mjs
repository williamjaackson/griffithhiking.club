import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
test("gallery sends original HEIC bytes, creates only a separate thumbnail, and retries a lost publish acknowledgement idempotently", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ghc-gallery-original-")),
    original = new Uint8Array([0, 255, 1, 2, 3, 4, 5, 6, 0, 9, 8, 7]),
    preview = new Uint8Array([255, 216, 255, 217]),
    values = new Map(),
    uploads = [],
    calls = [];
  let owner = "alice",
    published = false,
    loseAck = true,
    removed = 0;
  const fixture = {
    calls,
    uploads,
    original,
    preview,
    picker: async (options) => {
      assert.equal(options.quality, 1);
      assert.equal(options.allowsEditing, false);
      assert.equal(options.preferredAssetRepresentationMode, "current");
      assert.equal(options.base64, false);
      assert.equal(options.exif, true);
      assert.equal(options.shouldDownloadFromNetwork, true);
      return {
        canceled: false,
        assets: [
          {
            uri: "original.heic",
            mimeType: "image/heic",
            fileName: "IMG.HEIC",
            width: 8000,
            height: 6000,
            exif: {
              DateTimeOriginal: "2026:11:15 09:30:00",
              OffsetTimeOriginal: "+10:00",
            },
          },
        ],
      };
    },
    manipulate(uri) {
      assert.equal(uri, "original.heic");
      return {
        resize(size) {
          calls.push(["thumbnail resize", size]);
        },
        async renderAsync() {
          return {
            async saveAsync(options) {
              assert.equal(options.format, "jpeg");
              return { uri: "thumbnail.jpg" };
            },
            release() {},
          };
        },
        release() {},
      };
    },
    files: {
      async size(uri) {
        return uri === "original.heic" ? original.length : preview.length;
      },
      async save(photo, source, thumb) {
        assert.equal(source, "original.heic");
        assert.equal(thumb, "thumbnail.jpg");
        assert.equal(photo.mimeType, "image/heic");
      },
      async get() {
        return { original: new Blob([original]), preview: new Blob([preview]) };
      },
      async remove() {
        removed++;
      },
      async clear() {},
      async fetch(url, options) {
        uploads.push({
          url,
          bytes: new Uint8Array(await options.body.arrayBuffer()),
          type: options.headers["Content-Type"],
        });
        return { ok: true };
      },
    },
    store: {
      set: async (k, v) => values.set(k, v),
      remove: async (k) => values.delete(k),
      list: async (prefix) =>
        [...values]
          .filter(([k]) => k.startsWith(prefix))
          .map(([key, value]) => ({ key, value })),
    },
    db: {
      auth: {
        getSession: async () => ({
          data: {
            session: { user: { id: owner }, access_token: "test-token" },
          },
        }),
      },
      rpc(name, args) {
        calls.push([name, args]);
        const result = (async () => {
          if (name === "gallery_prepare")
            return {
              data: {
                path: "alice/fixed/original.heic",
                previewPath: "alice/fixed/preview.jpg",
                published,
              },
              error: null,
            };
          if (name === "gallery_publish") {
            published = true;
            if (loseAck) {
              loseAck = false;
              return { error: { message: "lost acknowledgement" } };
            }
            return { error: null };
          }
          throw new Error(name);
        })();
        result.abortSignal = () => result;
        return result;
      },
    },
  };
  globalThis.galleryUploadFixture = fixture;
  const f = "globalThis.galleryUploadFixture",
    stubs = {
      "expo-image-picker": `export const launchImageLibraryAsync=(...a)=>${f}.picker(...a),UIImagePickerPreferredAssetRepresentationMode={Current:'current'};`,
      "expo-image-manipulator": `export const ImageManipulator={manipulate:(...a)=>${f}.manipulate(...a)},SaveFormat={JPEG:'jpeg'};`,
      "expo-crypto": `export const randomUUID=()=>'fixed';`,
      "./supabase": `export const database=()=>${f}.db;`,
      "./local-store": `export const localStore=${f}.store;`,
      "./gallery-files": `export const galleryFiles=${f}.files;`,
    };
  try {
    await build({
      entryPoints: [resolve("src/data/gallery.ts")],
      outfile: join(dir, "gallery.mjs"),
      bundle: true,
      format: "esm",
      platform: "node",
      plugins: [
        {
          name: "boundaries",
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
    const api = await import(join(dir, "gallery.mjs"));
    await api.pickGalleryPhotos("alice", "event");
    const [photo] = await api.pendingGalleryUploads("alice", "event");
    assert.ok(photo);
    assert.equal(photo.bytes, original.length);
    assert.equal(photo.width, 8000);
    assert.equal(photo.takenAt, "2026-11-14T23:30:00.000Z");
    await assert.rejects(
      api.uploadGalleryPhoto(photo, new AbortController().signal),
      { message: "lost acknowledgement" },
    );
    assert.equal(
      calls.find(([n]) => n === "gallery_prepare")[1].captured_at,
      photo.takenAt,
    );
    assert.equal(removed, 0);
    assert.equal((await api.pendingGalleryUploads("alice", "event")).length, 1);
    assert.deepEqual(uploads[0].bytes, original);
    assert.equal(uploads[0].type, "image/heic");
    assert.deepEqual(uploads[1].bytes, preview);
    assert.equal(uploads[1].type, "image/jpeg");
    owner = "bob";
    await assert.rejects(
      api.uploadGalleryPhoto(photo, new AbortController().signal),
      /Account changed/,
    );
    assert.equal(uploads.length, 2);
    owner = "alice";
    await api.uploadGalleryPhoto(photo, new AbortController().signal);
    assert.equal(uploads.length, 2, "published retry does not reupload");
    assert.equal(
      calls.filter(([n]) => n === "gallery_publish").length,
      1,
      "published acknowledgement retry does not republish",
    );
    assert.equal(removed, 1);
    assert.equal((await api.pendingGalleryUploads("alice", "event")).length, 0);
  } finally {
    delete globalThis.galleryUploadFixture;
    await rm(dir, { recursive: true, force: true });
  }
});
