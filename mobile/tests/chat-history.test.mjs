import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
let dir, api;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ghc-history-"));
  const f = "globalThis.chatHistoryFixture";
  const stubs = {
    react: `export const createContext=()=>({});export const useContext=()=>${f}.context;export const useState=(...a)=>${f}.state(...a);export const useRef=(...a)=>${f}.ref(...a);export const useEffect=(...a)=>${f}.effect(...a);export const useCallback=(...a)=>${f}.memo(...a);`,
    "react/jsx-runtime": `export const jsx=(type,props)=>({type,props}),jsxs=jsx;`,
    "react-native": `export const AppState={currentState:'active'};`,
    "expo-router": `export const router={dismissTo:(...a)=>${f}.routes.push(a)};export const useFocusEffect=f=>${f}.effect(f,[f]);`,
    "./supabase": `export const database=()=>({rpc:(...a)=>${f}.rpc(...a)});`,
    "./club-provider": `export const useClub=()=>({member:{id:'alice'}});`,
    "./chat-store": `export const cachedChat=(...a)=>${f}.cached(...a);export const cacheChat=(...a)=>${f}.cache(...a);export const forgetChat=(...a)=>${f}.forget(...a);export const cacheChatList=async()=>{};export const cachedChatList=async()=>[];export const setChatOwner=()=>{};export const useOutbox=()=>[];export const chatOutbox={flush:async()=>{}};`,
  };
  await build({
    entryPoints: [resolve("src/data/chats.tsx")],
    outfile: join(dir, "history.mjs"),
    bundle: true,
    format: "esm",
    platform: "node",
    jsx: "automatic",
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
  api = await import(join(dir, "history.mjs"));
});
after(async () => {
  delete globalThis.chatHistoryFixture;
  await rm(dir, { recursive: true, force: true });
});
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
const message = (seq) => ({
  id: String(seq),
  seq,
  body: String(seq),
  author: null,
  system: false,
  deleted: false,
  reactions: [],
  createdAt: "2026-11-17T00:00:00Z",
});
const page = (top, bottom, extra = {}) => ({
  channel: { id: "event" },
  messages: Array.from({ length: top - bottom + 1 }, (_, i) =>
    message(top - i),
  ),
  lastRead: 20,
  hasOlder: bottom > 1,
  hasNewer: top < 200,
  unreadMessage: "21",
  ...extra,
});
function harness({
  rpc,
  cached = async () => null,
  target,
  unread = true,
} = {}) {
  const cells = [],
    effects = [],
    calls = [],
    routes = [],
    forgotten = [],
    saved = [];
  let cursor = 0,
    dirty = true,
    result;
  const same = (a, b) =>
    a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const fixture = {
    context: { revision: 0 },
    calls,
    routes,
    forgotten,
    saved,
    rpc: async (name, args) => {
      calls.push({ name, args });
      return rpc(name, args);
    },
    cached,
    cache: async (...args) => saved.push(args),
    forget: async (...args) => forgotten.push(args),
    state(initial) {
      const i = cursor++;
      cells[i] ??= {
        value: typeof initial === "function" ? initial() : initial,
      };
      return [
        cells[i].value,
        (v) => {
          const next = typeof v === "function" ? v(cells[i].value) : v;
          if (!Object.is(next, cells[i].value)) {
            cells[i].value = next;
            dirty = true;
          }
        },
      ];
    },
    ref(initial) {
      const i = cursor++;
      cells[i] ??= { current: initial };
      return cells[i];
    },
    memo(fn, deps) {
      const i = cursor++;
      if (!same(cells[i]?.deps, deps)) cells[i] = { value: fn, deps };
      return cells[i].value;
    },
    effect(fn, deps) {
      const i = cursor++;
      if (!same(cells[i]?.deps, deps)) {
        effects.push(() => {
          cells[i]?.cleanup?.();
          cells[i] = { deps, cleanup: fn() };
        });
      }
    },
  };
  globalThis.chatHistoryFixture = fixture;
  const render = () => {
    cursor = 0;
    dirty = false;
    result = api.useChatHistory("event", target, unread);
    while (effects.length) effects.shift()();
  };
  render();
  return {
    ...fixture,
    get value() {
      return result;
    },
    async settle() {
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setImmediate(r));
        if (dirty) render();
      }
    },
    unmount() {
      for (const c of cells) c?.cleanup?.();
    },
  };
}
test("unread opening uses server anchor; refresh keeps original divider and contiguous range", async () => {
  const h = harness({
    rpc: async (name, args) => ({
      data:
        name === "chat_unread_window"
          ? page(45, 1)
          : page(45, 1, { lastRead: 30, unreadMessage: undefined }),
      error: null,
    }),
  });
  await h.settle();
  assert.equal(h.value.unreadMessage, "21");
  assert.equal(h.value.opening, false);
  assert.equal(h.value.hasNewer, true);
  await h.value.refresh();
  await h.settle();
  assert.equal(
    h.value.unreadMessage,
    "21",
    "read acknowledgements must not move divider",
  );
  assert.equal(
    h.calls.at(-1).args.before_seq,
    46,
    "refresh stays at unread window, not latest page",
  );
  assert.ok(
    !h.calls.some((c) => c.name === "chat_mark_read"),
    "loading history never marks it read",
  );
  h.unmount();
});
test("offline opening retains cached messages but waits for server unread position; reconnect recovers", async () => {
  let online = false;
  const h = harness({
    cached: async () => page(200, 151),
    rpc: async () =>
      online
        ? { data: page(45, 1), error: null }
        : { data: null, error: { message: "offline" } },
  });
  await h.settle();
  assert.equal(h.value.data.messages[0].seq, 200);
  assert.equal(h.value.opening, true);
  assert.match(h.value.error, /refresh/);
  online = true;
  await h.value.refresh();
  await h.settle();
  assert.equal(h.value.unreadMessage, "21");
  assert.equal(h.value.data.messages[0].seq, 45);
  assert.equal(h.value.error, null);
  assert.equal(h.value.opening, false);
  h.unmount();
});
test("reply navigation loads the explicit target instead of unread opening", async () => {
  const h = harness({
    target: "90",
    rpc: async () => ({ data: page(114, 65), error: null }),
  });
  await h.settle();
  assert.ok(
    h.calls.every(
      (c) => c.name === "chat_message_window" && c.args.target_message === "90",
    ),
  );
  assert.equal(h.value.unreadMessage, null);
  assert.equal(h.value.hasNewer, true);
  api.jumpToChatMessage("event", "90");
  assert.equal(h.routes[0][0].pathname, "/chat/[id]");
  assert.equal(h.routes[0][0].params.message, "90");
  h.unmount();
});
test("jump to latest bypasses unread anchoring and does not reopen the same unread page", async () => {
  const h = harness({
    unread: false,
    rpc: async () => ({ data: page(200, 151), error: null }),
  });
  await h.settle();
  assert.ok(h.calls.every((c) => c.name === "chat_history"));
  assert.equal(h.value.unreadMessage, null);
  assert.equal(h.value.hasNewer, false);
  h.unmount();
});
test("a late refresh response cannot overwrite a newer response", async () => {
  let gate = null;
  const h = harness({
    rpc: async () => (gate ? gate.promise : { data: page(45, 1), error: null }),
  });
  await h.settle();
  gate = deferred();
  const old = gate;
  const stale = h.value.refresh();
  gate = null;
  await h.value.refresh();
  await h.settle();
  old.resolve({ data: page(200, 151), error: null });
  await stale;
  await h.settle();
  assert.equal(h.value.data.messages[0].seq, 45);
  h.unmount();
});
test("access revocation clears cached conversation on refresh", async () => {
  let revoked = false;
  const h = harness({
    rpc: async () =>
      revoked
        ? { data: null, error: { code: "42501" } }
        : { data: page(45, 1), error: null },
  });
  await h.settle();
  revoked = true;
  await h.value.refresh();
  await h.settle();
  assert.equal(h.value.data, null);
  assert.equal(h.value.error, "Chat unavailable.");
  assert.deepEqual(h.forgotten, [["alice", "event"]]);
  h.unmount();
});
test("newer pagination fills the immediate gap without duplicate rows", async () => {
  const h = harness({
    rpc: async (name, args) => ({
      data: name === "chat_unread_window" ? page(45, 1) : page(95, 46),
      error: null,
    }),
  });
  await h.settle();
  await h.value.newer();
  await h.settle();
  assert.deepEqual(
    h.value.data.messages.map((m) => m.seq),
    Array.from({ length: 95 }, (_, i) => 95 - i),
  );
  assert.equal(h.calls.at(-1).args.after_seq, 45);
  assert.equal(h.value.unreadMessage, "21");
  h.unmount();
});

test("throwing network failures during pagination are recoverable without losing loaded history", async () => {
  let offline = false;
  const h = harness({
    rpc: async (name) => {
      if (offline) throw new Error("connection closed");
      return { data: page(90, 41), error: null };
    },
  });
  await h.settle();
  offline = true;
  await assert.doesNotReject(h.value.newer());
  await h.settle();
  assert.equal(h.value.data.messages.length, 50);
  assert.match(h.value.error, /newer messages/);
  assert.equal(h.value.newerLoading, false);
  await assert.doesNotReject(h.value.older());
  await h.settle();
  assert.equal(h.value.data.messages.length, 50);
  assert.match(h.value.error, /earlier messages/);
  assert.equal(h.value.olderLoading, false);
  h.unmount();
});
