import assert from "node:assert/strict";
import { test } from "node:test";
import { accessoryDataUri, accessorySvg } from "./avatar-accessory.ts";

test("role accessories use the approved outlines and preserve Gaze transforms", () => {
  for (const shapeVariant of [
    "circle",
    "square",
    "triangle",
    "pentagon",
    "hexagon",
    "octagon",
    "diamond",
    "pill",
    "column",
    "egg",
    "arch",
  ]) {
    const metadata = {
      options: {
        shapeVariant,
        shapeRotate: 7,
        shapeScale: 1.02,
        shapeTranslateX: 0,
        shapeTranslateY: 0,
      },
    };
    const variants = new Set<string>();
    for (const role of ["admin", "manager", "priority"] as const) {
      const svg = accessorySvg(metadata, role);
      assert.ok(svg);
      assert.ok(
        svg.includes(
          'stroke="#0f172a" stroke-width="2.2" stroke-linejoin="round"',
        ),
      );
      assert.ok(
        svg.includes(
          "rotate(7 50 50) translate(0 0) translate(50 50) scale(1.02)",
        ),
      );
      assert.equal(
        decodeURIComponent(accessoryDataUri(metadata, role)!.split(",")[1]),
        svg,
      );
      variants.add(svg);
    }
    assert.equal(variants.size, 3);
    assert.equal(accessorySvg(metadata, "default"), null);
  }
});

test("every accessory fails safely when metadata cannot be trusted", () => {
  for (const role of ["admin", "manager", "priority", "default"] as const) {
    assert.equal(accessorySvg(null, role), null);
    assert.equal(
      accessoryDataUri({ options: { shapeVariant: "unknown" } }, role),
      null,
    );
  }
});
