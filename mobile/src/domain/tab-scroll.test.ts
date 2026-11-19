import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleTab, settledTab } from "./tab-scroll.ts";

test("highlight changes as soon as a page occupies the majority", () => {
  assert.equal(visibleTab(199, 400, 3), 0);
  assert.equal(visibleTab(201, 400, 3), 1);
  assert.equal(visibleTab(601, 400, 3), 2);
  assert.equal(visibleTab(599, 400, 3), 1);
});
test("stale animation endings cannot override the latest tab tap", () => {
  assert.equal(settledTab(400, 400, 3, 2), null);
  assert.equal(settledTab(800, 400, 3, 0), null);
  assert.equal(settledTab(0, 400, 3, 0), 0);
});
test("a user drag takes control and only commits when settled", () => {
  assert.equal(settledTab(430, 400, 3, null), null);
  assert.equal(settledTab(400, 400, 3, null), 1);
  assert.equal(visibleTab(-20, 400, 3), 0);
  assert.equal(visibleTab(1000, 400, 3), 2);
});
