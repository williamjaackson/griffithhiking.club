import assert from "node:assert/strict";
import { test } from "node:test";
import { accessorySvg, gazeUrl } from "./avatar-accessory.ts";
const crownSvg = (metadata: unknown) => accessorySvg(metadata, "admin");
const options = {
  shapeVariant: "circle",
  shapeRotate: 7.741,
  shapeScale: 0.9759,
  shapeTranslateX: 0,
  shapeTranslateY: 0,
};
test("crown follows the sampled head rotation and scale without changing the avatar seed", () => {
  const svg = crownSvg({ options });
  assert.ok(
    svg?.includes(
      "rotate(7.741 50 50) translate(0 0) translate(50 50) scale(0.9759)",
    ),
  );
  assert.equal(
    gazeUrl("a&b", "json").replace("/json?", "/png?"),
    gazeUrl("a&b", "png"),
  );
  assert.ok(gazeUrl("a&b", "png").includes("seed=a%26b&"));
});
test("crown adapts to every Gaze silhouette", () => {
  for (const shapeVariant of [
    "arch",
    "circle",
    "column",
    "diamond",
    "egg",
    "hexagon",
    "octagon",
    "pentagon",
    "pill",
    "square",
    "triangle",
  ]) {
    assert.ok(
      crownSvg({ options: { ...options, shapeVariant } }),
      shapeVariant,
    );
  }
  assert.notEqual(
    crownSvg({ options }),
    crownSvg({ options: { ...options, shapeVariant: "pill" } }),
  );
});
test("unknown or malformed avatar metadata cannot create a misplaced crown", () => {
  for (const value of [
    null,
    {},
    { options: null },
    { options: { ...options, shapeVariant: "__proto__" } },
    { options: { ...options, shapeScale: NaN } },
    { options: { ...options, shapeRotate: "<script>" } },
  ])
    assert.equal(crownSvg(value), null);
});
