import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("popups preserve content through a quick close and cancel stale dismissals on reopen", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ghc-popup-"));
  const f = {
    cells: [],
    cursor: 0,
    effects: [],
    animations: [],
    dirty: false,
    reduced: false,
  };
  globalThis.popupFixture = f;
  f.state = (initial) => {
    const index = f.cursor++;
    if (!f.cells[index]) {
      const cell = {
        value: typeof initial === "function" ? initial() : initial,
      };
      cell.set = (next) => {
        const value = typeof next === "function" ? next(cell.value) : next;
        if (value !== cell.value) {
          cell.value = value;
          f.dirty = true;
        }
      };
      f.cells[index] = cell;
    }
    return [f.cells[index].value, f.cells[index].set];
  };
  f.effect = (run, deps) => {
    const index = f.cursor++,
      previous = f.cells[index];
    if (!previous || deps.some((dep, i) => dep !== previous.deps[i])) {
      f.cells[index] = { deps, cleanup: previous?.cleanup };
      f.effects.push(() => {
        previous?.cleanup?.();
        f.cells[index].cleanup = run();
      });
    }
  };
  const stubs = {
    react: `const f=globalThis.popupFixture;export const useCallback=f=>f;export const useState=v=>f.state(v);export const useRef=v=>f.state(()=>({current:v}))[0];export const useEffect=f.effect,useLayoutEffect=f.effect;`,
    "react/jsx-runtime": `export const jsx=(type,props)=>({type,props}),jsxs=jsx;`,
    "react-native-reanimated": `export const useReducedMotion=()=>globalThis.popupFixture.reduced;`,
    "react-native": `export const Modal='modal',Platform={OS:'android'},Easing={cubic:'cubic',out:v=>v};export const Animated={View:'animated',Value:class {constructor(v){this.value=v}},timing:(value,config)=>{const a={config,start(cb){this.cb=cb},stop(){this.cb?.({finished:false})},finish(){value.value=config.toValue;this.cb({finished:true})}};globalThis.popupFixture.animations.push(a);return a;}};`,
  };
  try {
    const outfile = join(folder, "popup.mjs");
    await build({
      entryPoints: [resolve("src/components/popup.tsx")],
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
    const { Popup } = await import(outfile);
    let props,
      tree,
      dismissals = 0;
    const render = (next = props) => {
      props = next;
      do {
        f.dirty = false;
        f.cursor = 0;
        tree = Popup(props);
        f.effects.splice(0).forEach((effect) => effect());
      } while (f.dirty);
      return tree;
    };
    const menu = { title: "Message", buttons: ["Reply", "Edit", "Delete"] };
    render({ visible: true, children: menu, onDismiss: () => dismissals++ });
    assert.equal(f.animations.at(-1).config.duration, 130);
    f.animations.at(-1).finish();
    render({
      ...props,
      visible: false,
      children: { title: "Message", buttons: [] },
    });
    assert.equal(
      tree.props.visible,
      true,
      "native modal remains mounted during fade",
    );
    assert.equal(
      tree.props.children.props.children,
      menu,
      "buttons remain visible even after selected item is cleared",
    );
    assert.equal(
      tree.props.children.props.pointerEvents,
      "none",
      "closing controls cannot be triggered twice",
    );
    assert.equal(f.animations.at(-1).config.duration, 90);
    const closing = f.animations.at(-1);
    const replacement = { title: "Another message", buttons: ["Reply"] };
    render({ ...props, visible: true, children: replacement });
    closing.cb({ finished: false });
    render();
    assert.equal(
      tree.props.visible,
      true,
      "cancelled close does not hide reopened popup",
    );
    assert.equal(tree.props.children.props.children, replacement);
    assert.equal(dismissals, 0);
    render({ ...props, visible: false, children: null });
    f.animations.at(-1).finish();
    render();
    assert.equal(tree.props.visible, false);
    assert.equal(dismissals, 1, "next popup can open after dismissal");
    tree.props.onDismiss();
    assert.equal(
      dismissals,
      1,
      "native and fallback dismissal callbacks cannot duplicate actions",
    );
    f.reduced = true;
    render({ ...props, visible: true, children: menu });
    assert.equal(
      f.animations.at(-1).config.duration,
      0,
      "reduced motion disables fade",
    );
  } finally {
    delete globalThis.popupFixture;
    await rm(folder, { recursive: true, force: true });
  }
});
