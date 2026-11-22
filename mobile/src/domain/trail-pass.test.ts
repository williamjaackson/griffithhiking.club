import { test } from "node:test";
import assert from "node:assert/strict";
import { memberPassLink } from "./trail-pass.ts";

test("trail pass keeps scan details in the URL fragment and includes the member ID", () => {
  const link = new URL(
    memberPassLink({
      name: "Alex Marie Johnson",
      phone: "+61412345678",
      number: "GHC-AB12-CD34-EF56",
    }),
  );
  assert.equal(link.origin + link.pathname, "https://griffithhiking.club/");
  assert.equal(link.search, "");
  const data = new URLSearchParams(link.hash.slice(1));
  assert.equal(data.get("f"), "Alex");
  assert.equal(data.get("l"), "Marie Johnson");
  assert.equal(data.get("p"), "0412345678");
  assert.equal(data.get("s"), "");
  assert.equal(data.get("m"), "GHC-AB12-CD34-EF56");
});
test("skipped phone and Unicode names are preserved without fabricated contact details", () => {
  const data = new URLSearchParams(
    new URL(
      memberPassLink({
        name: "Zoë O’Neil",
        phone: null,
        number: "GHC-AB12-CD34-EF56",
      }),
    ).hash.slice(1),
  );
  assert.equal(data.get("f"), "Zoë");
  assert.equal(data.get("l"), "O’Neil");
  assert.equal(data.get("p"), "");
});
