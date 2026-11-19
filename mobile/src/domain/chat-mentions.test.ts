import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mentionQuery,
  insertMention,
  mentionedPeople,
  mentionsEveryone,
} from "./chat-mentions.ts";
import type { MemberSummary } from "./club.ts";
const jess: MemberSummary = {
  id: "jess",
  name: "Jessica Example",
  avatarSeed: "test-jess",
  isOfficer: false,
  role: "default",
};
test("mention suggestions start at an @ word, not an email, and follow the cursor", () => {
  assert.equal(mentionQuery("jessica@griffithuni.edu.au", 24), null);
  assert.deepEqual(mentionQuery("Hi @Jes tomorrow", 7), {
    query: "Jes",
    start: 3,
    end: 7,
  });
  assert.equal(mentionQuery("Hi @Jess\nTomorrow", 17), null);
  assert.deepEqual(mentionQuery("@", 1), { query: "", start: 0, end: 1 });
});
test("choosing a mention preserves text after the cursor and records only selected names still in the message", () => {
  assert.equal(
    insertMention("Hi @Jes tomorrow", { start: 3, end: 7 }, jess),
    "Hi @Jessica Example  tomorrow",
  );
  assert.deepEqual(mentionedPeople("Hi @Jessica Example", [jess, jess]), [
    jess,
  ]);
  assert.deepEqual(mentionedPeople("Hi Jessica", [jess]), []);
});

test("everyone mention must be a standalone token, not an email or a longer name", () => {
  assert.equal(mentionsEveryone("Hi @everyone!"), true);
  assert.equal(mentionsEveryone("@everyone"), true);
  assert.equal(mentionsEveryone("name@everyone.com"), false);
  assert.equal(mentionsEveryone("@everyonex"), false);
  assert.equal(mentionsEveryone("@everyone_else"), false);
});
