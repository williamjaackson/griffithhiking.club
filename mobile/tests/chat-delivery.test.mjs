import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("real photo upload + outbox recover partial uploads and lost send acknowledgement without duplicate objects or messages", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "ghc-delivery-"));
  const values = new Map(),
    objects = new Map(),
    messages = new Map(),
    trace = [];
  let loseUploadAck = true,
    loseSendAck = true,
    localPhoto = true;
  const fixture = {
    store: {
      get: async (k) => values.get(k) ?? null,
      set: async (k, v) => values.set(k, v),
      remove: async (k) => values.delete(k),
      list: async (prefix) =>
        [...values]
          .filter(([k]) => k.startsWith(prefix))
          .map(([key, value]) => ({ key, value })),
    },
    files: {
      get: async () => (localPhoto ? { image: "AQID", preview: "BAUG" } : null),
      remove: async () => {
        localPhoto = false;
        trace.push("local photo cleaned");
      },
    },
    db: {
      rpc(name, args) {
        const promise = (async () => {
          trace.push(name);
          if (name === "chat_prepare_photo")
            return {
              data: {
                attached: messages.size > 0,
                path: "alice/photo/image.jpg",
                previewPath: "alice/photo/preview.jpg",
              },
              error: null,
            };
          assert.equal(name, "chat_send");
          assert.equal(args.message_id, "stable-message");
          assert.deepEqual(args.photo_ids, ["stable-photo"]);
          messages.set(args.message_id, args);
          if (loseSendAck) {
            loseSendAck = false;
            return {
              data: null,
              error: { message: "connection lost after commit" },
            };
          }
          return { data: null, error: null };
        })();
        promise.abortSignal = () => promise;
        return promise;
      },
      storage: {
        from(bucket) {
          assert.equal(bucket, "club-photos");
          return {
            async upload(path, body, options) {
              assert.equal(options.upsert, false);
              trace.push("upload " + path);
              if (objects.has(path)) return { error: { statusCode: "409" } };
              objects.set(path, body);
              if (path.endsWith("preview.jpg") && loseUploadAck) {
                loseUploadAck = false;
                throw new Error("connection lost after upload");
              }
              return { error: null };
            },
          };
        },
      },
    },
  };
  globalThis.chatDeliveryFixture = fixture;
  const f = "globalThis.chatDeliveryFixture";
  const stubs = {
    react: `export const useEffect=()=>{},useState=()=>[];`,
    "./local-store": `export const localStore=${f}.store;`,
    "./photo-files": `export const photoFiles=${f}.files;`,
    "./supabase": `export const database=()=>${f}.db;`,
    "expo-image-manipulator": `export const ImageManipulator={},SaveFormat={JPEG:'jpeg'};`,
    "expo-image-picker": `export const launchImageLibraryAsync=()=>{};`,
    "expo-crypto": `export const randomUUID=()=>{};`,
  };
  try {
    await build({
      entryPoints: [resolve("src/data/chat-store.ts")],
      outfile: join(folder, "delivery.mjs"),
      bundle: true,
      platform: "node",
      format: "esm",
      plugins: [
        {
          name: "native-and-transport-boundaries",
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
    const { chatOutbox, setChatOwner } = await import(
      join(folder, "delivery.mjs")
    );
    setChatOwner("alice");
    await chatOutbox.enqueue({
      id: "stable-message",
      owner: "alice",
      channel: "event",
      body: "Photo from the walk",
      photos: [
        {
          id: "stable-photo",
          width: 20,
          height: 20,
          bytes: 3,
          previewBytes: 3,
        },
      ],
      createdAt: "2026-11-17T00:00:00Z",
      reply: null,
      attempts: 0,
      state: "pending",
    });
    await chatOutbox.flush("alice");
    assert.equal(objects.size, 2);
    assert.equal(messages.size, 0);
    assert.equal(localPhoto, true);
    assert.equal((await chatOutbox.entries("alice"))[0].state, "pending");
    t.diagnostic(
      "Dropped preview-upload acknowledgement: 2 objects, 0 messages, local photo retained.",
    );
    await chatOutbox.flush("alice");
    assert.equal(objects.size, 2);
    assert.equal(messages.size, 1);
    assert.equal(localPhoto, true);
    assert.equal((await chatOutbox.entries("alice")).length, 1);
    t.diagnostic(
      "Retried uploads, then dropped send acknowledgement: still 2 objects, exactly 1 committed message.",
    );
    await Promise.all(
      Array.from({ length: 20 }, () => chatOutbox.flush("alice")),
    );
    assert.equal(objects.size, 2);
    assert.equal(messages.size, 1);
    assert.equal(localPhoto, false);
    assert.equal((await chatOutbox.entries("alice")).length, 0);
    assert.equal(
      trace.filter((x) => x === "chat_send").length,
      2,
      "one send retry for twenty concurrent triggers",
    );
    t.diagnostic(
      "20 simultaneous reconnect triggers: 1 retry, 1 message total, queue cleared only after acknowledgement.",
    );
  } finally {
    delete globalThis.chatDeliveryFixture;
    await rm(folder, { recursive: true, force: true });
  }
});
