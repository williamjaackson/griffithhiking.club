import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
for (const failure of [null, "sync", "events"])
  test(`Home pull refreshes every section and waits for completion (${failure ?? "success"})`, async () => {
    const folder = await mkdtemp(join(tmpdir(), "ghc-home-refresh-"));
    const sync = deferred(),
      board = deferred();
    const trace = [],
      cells = [];
    globalThis.pageRefreshFixture = {
      trace,
      cells,
      account: async () => {
        trace.push("account");
      },
      sync: async () => {
        trace.push("sync");
        await sync.promise;
        trace.push("synced");
        if (failure === "sync") throw new Error("Offline upload");
      },
      events: async () => {
        trace.push("events");
        if (failure === "events") throw new Error("Events unavailable");
      },
      history: async () => {
        trace.push("history");
      },
      board: async () => {
        trace.push("board");
        await board.promise;
      },
    };
    const fixture = "globalThis.pageRefreshFixture";
    const stubs = {
      react: `export const useCallback=f=>f;export const useRef=v=>({current:v});export const useEffect=()=>{};export function useState(v){const c={value:typeof v==='function'?v():v};${fixture}.cells.push(c);return [c.value,v=>{c.value=typeof v==='function'?v(c.value):v;}];}`,
      "react/jsx-runtime": `export const Fragment='fragment';export const jsx=(type,props)=>({type,props}),jsxs=jsx;`,
      "react-native": `export const ActivityIndicator='spinner',Pressable='pressable',Text='text',View='view',StyleSheet={create:x=>x};`,
      "expo-router": `export const router={push(){}};export const useFocusEffect=()=>{};`,
      "./club-provider": `export const useClub=()=>({member:{id:'member'},refreshAccount:${fixture}.account});`,
      "../../data/club-provider": `export const useClub=()=>({member:{id:'member'},refreshAccount:${fixture}.account});`,
      "./checkin-store": `export const syncCheckIns=${fixture}.sync;`,
      "../../data/events": `export const useEvents=()=>({events:[],refresh:${fixture}.events,pullToRefresh:${fixture}.events});`,
      "../../data/hike-history": `export const useHikeHistory=()=>({stats:null,refresh:${fixture}.history});`,
      "../../data/leaderboard": `export const useLeaderboard=()=>({data:null,refresh:${fixture}.board});`,
      "../../components/ui": `export const Body='body',Button='button',Icon='icon',Page='page',Section='section';`,
      "../../components/nothing-here": `export const NothingHere='empty';`,
      "../../components/forms": `export const ErrorText='error';`,
      "../../components/event-card": `export const EventCard='event';`,
      "../../components/trail-dashboard": `export const TrailDashboard='stats';`,
      "../../domain/club": `export const upcomingEvents=()=>[];`,
    };
    try {
      await build({
        entryPoints: [resolve("src/app/(tabs)/index.tsx")],
        bundle: true,
        platform: "node",
        format: "esm",
        jsx: "automatic",
        outfile: join(folder, "home.mjs"),
        logLevel: "silent",
        plugins: [
          {
            name: "boundaries",
            setup(b) {
              b.onResolve({ filter: /.*/ }, (args) =>
                args.path in stubs
                  ? { path: args.path, namespace: "stub" }
                  : undefined,
              );
              b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
                contents: stubs[args.path],
                loader: "js",
              }));
            },
          },
        ],
      });
      const { default: Home } = await import(join(folder, "home.mjs"));
      const page = Home();
      page.props.onRefresh();
      page.props.onRefresh();
      await new Promise((r) => setImmediate(r));
      assert.equal(
        trace.filter((name) => name === "sync").length,
        1,
        "repeated pulls share one refresh",
      );
      assert.ok(
        trace.includes("sync"),
        "pull must explicitly reconcile attendance",
      );
      assert.ok(
        !trace.includes("board"),
        "rankings must wait for pending uploads",
      );
      sync.resolve();
      await new Promise((r) => setImmediate(r));
      assert.ok(
        ["account", "events", "history", "board"].every((name) =>
          trace.includes(name),
        ),
        "all Home data refreshes",
      );
      assert.ok(
        cells.some((c) => c.value === true),
        "spinner remains active while leaderboard is loading",
      );
      board.resolve();
      await new Promise((r) => setImmediate(r));
      assert.ok(
        !cells.some((c) => c.value === true),
        "spinner finishes after the last page request",
      );
    } finally {
      sync.resolve();
      board.resolve();
      delete globalThis.pageRefreshFixture;
      await rm(folder, { recursive: true, force: true });
    }
  });
