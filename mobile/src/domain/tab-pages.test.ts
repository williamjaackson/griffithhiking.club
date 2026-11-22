import assert from "node:assert/strict";
import { test } from "node:test";
import { tabPages } from "./tab-pages.ts";

const routeNames = ["index", "pass"];

test("Membership is present before its first visit", () => {
  const result = tabPages(
    { routeNames, routes: [{ name: "index", key: "home-1" }], index: 0 },
    { "home-1": "Home", pass: "Membership" },
  );
  assert.deepEqual(result, {
    pages: [
      { name: "index", descriptor: "Home" },
      { name: "pass", descriptor: "Membership" },
    ],
    activeIndex: 0,
  });
});

test("a Membership deep link starts on the second physical page", () => {
  const result = tabPages(
    { routeNames, routes: [{ name: "pass", key: "pass-1" }], index: 0 },
    { index: "Home", "pass-1": "Membership" },
  );
  assert.deepEqual(
    result.pages.map((page) => page.descriptor),
    ["Home", "Membership"],
  );
  assert.equal(result.activeIndex, 1);
});

test("visiting Home after Membership does not reorder the pager", () => {
  const result = tabPages(
    {
      routeNames,
      routes: [
        { name: "pass", key: "pass-1" },
        { name: "index", key: "home-1" },
      ],
      index: 1,
    },
    { "pass-1": "Membership", "home-1": "Home" },
  );
  assert.deepEqual(
    result.pages.map((page) => page.name),
    routeNames,
  );
  assert.equal(result.activeIndex, 0);
});

test("a direct chat link selects the fourth page with Gallery before Chats", () => {
  const result = tabPages(
    {
      routeNames: ["index", "pass", "gallery", "chats"],
      routes: [{ name: "chats", key: "chat-1" }],
      index: 0,
    },
    {
      index: "Home",
      pass: "Membership",
      gallery: "Gallery",
      "chat-1": "Chats",
    },
  );
  assert.deepEqual(
    result.pages.map((page) => page.descriptor),
    ["Home", "Membership", "Gallery", "Chats"],
  );
  assert.equal(result.activeIndex, 3);
});
