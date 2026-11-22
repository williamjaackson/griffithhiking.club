import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const find = (tree, label) => {
  if (!tree || typeof tree !== "object") return;
  if (tree.props?.accessibilityLabel === label) return tree;
  for (const child of [tree.props?.children].flat(Infinity)) {
    const r = find(child, label);
    if (r) return r;
  }
};
test("photo options and save leave the viewer open behind their sheet", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ghc-gallery-viewer-"));
  const stubs = {
    react: `export const useRef=x=>({current:x}),useState=x=>[x,()=>{}];`,
    "react/jsx-runtime": `export const Fragment='fragment',jsx=(type,props)=>({type,props}),jsxs=jsx;`,
    "react-native": `export const FlatList='list',Pressable='press',ScrollView='scroll',Text='text',View='view',StyleSheet={create:x=>x},useWindowDimensions=()=>({width:390,height:844});`,
    "react-native-safe-area-context": `export const SafeAreaView='safe';`,
    "./popup": `export const Popup='popup';`,
    "./ui": `export const Icon='icon';`,
    "./gallery-image": `export const GalleryImage='image';`,
    "./member-avatar": `export const MemberAvatar='avatar';`,
    "./member-profile-link": `export const openMemberProfile=()=>{};`,
  };
  try {
    await build({
      entryPoints: [resolve("src/components/gallery-viewer.tsx")],
      outfile: join(dir, "view.mjs"),
      bundle: true,
      format: "esm",
      platform: "node",
      jsx: "automatic",
      plugins: [
        {
          name: "native",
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
    const { GalleryViewer } = await import(join(dir, "view.mjs"));
    const photo = {
      id: "p",
      createdAt: "2026-11-17T00:00:00Z",
      owner: { name: "A" },
    };
    let closed = 0,
      option,
      save;
    const tree = GalleryViewer({
      photos: [photo],
      initialIndex: 0,
      onClose: () => closed++,
      onOptions: (p) => (option = p),
      onSave: (p) => (save = p),
    });
    find(tree, "Photo options").props.onPress();
    assert.equal(option, photo);
    assert.equal(closed, 0, "opening options must not close the photo");
    find(tree, "Save photo").props.onPress();
    assert.equal(save, photo);
    assert.equal(closed, 0, "opening save must not close the photo");
    find(tree, "Close photo").props.onPress();
    assert.equal(closed, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
