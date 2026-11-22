import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("reply swipes follow ownership, cue once at threshold and cancel when pulled back", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ghc-swipe-"));
  const f = { styles: [], haptics: 0, replies: 0 };
  globalThis.swipeFixture = f;
  const stubs = {
    "react/jsx-runtime": `export const jsx=(type,props)=>({type,props}),jsxs=jsx;`,
    "react-native": `export const View='view',StyleSheet={create:v=>v};`,
    "react-native-gesture-handler": `export const GestureDetector='gesture';export const Gesture={Pan:()=>{const settings={};globalThis.swipeFixture.gesture=settings;const proxy=new Proxy({}, {get:(_,key)=>(v)=>{settings[key]=v;return proxy}});return proxy}};`,
    "react-native-reanimated": `export default {View:'animated'};export const Easing={cubic:'cubic',out:v=>v};export const runOnJS=f=>f,useSharedValue=v=>({value:v}),withTiming=v=>v,useAnimatedStyle=f=>{globalThis.swipeFixture.styles.push(f);return f};`,
    "expo-haptics": `export const selectionAsync=async()=>{globalThis.swipeFixture.haptics++};`,
    "./ui": `export const Icon='icon';`,
    "../theme": `export const colors={olive:'olive',pale:'pale'};`,
  };
  try {
    const outfile = join(folder, "swipe.mjs");
    await build({
      entryPoints: [resolve("src/components/swipe-reply.tsx")],
      outfile,
      bundle: true,
      format: "esm",
      platform: "node",
      jsx: "automatic",
      plugins: [
        {
          name: "fixture",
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
    const { SwipeReply } = await import(outfile);
    for (const own of [false, true]) {
      f.styles = [];
      f.haptics = 0;
      f.replies = 0;
      SwipeReply({
        own,
        enabled: true,
        onReply: () => f.replies++,
        children: "message",
      });
      const g = f.gesture,
        sign = own ? -1 : 1;
      assert.equal(
        Math.sign(g.activeOffsetX),
        sign,
        "own messages activate leftward, others rightward",
      );
      g.onStart();
      g.onUpdate({ translationX: sign * 30 });
      g.onEnd();
      g.onFinalize();
      assert.equal(f.replies, 0, "short swipe does not reply");
      g.onStart();
      g.onUpdate({ translationX: sign * 65 });
      g.onUpdate({ translationX: sign * 70 });
      assert.equal(f.haptics, 1, "threshold has one haptic per gesture");
      g.onEnd();
      g.onFinalize();
      assert.equal(f.replies, 1);
      assert.equal(
        f.styles[0]().transform[0].translateX,
        0,
        "message returns to its resting position",
      );
      g.onStart();
      g.onUpdate({ translationX: sign * 65 });
      g.onUpdate({ translationX: sign * 20 });
      g.onEnd();
      g.onFinalize();
      assert.equal(f.replies, 1, "pulling back cancels reply");
      g.onStart();
      g.onUpdate({ translationX: sign * 80 });
      const first = Math.abs(f.styles[0]().transform[0].translateX);
      g.onUpdate({ translationX: sign * 120 });
      assert.ok(
        Math.abs(f.styles[0]().transform[0].translateX) > first,
        "resistance keeps following the finger instead of hitting a hard stop",
      );
      g.onFinalize();
    }
  } finally {
    delete globalThis.swipeFixture;
    await rm(folder, { recursive: true, force: true });
  }
});
