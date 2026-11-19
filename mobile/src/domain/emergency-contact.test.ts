import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeEmergencyContact } from "./emergency-contact.ts";
const contact = {
  name: " Contact Name ",
  relationship: " Parent ",
  phone: "0412 345 678",
};
test("emergency contacts trim names and accept Australian or international phones", () => {
  assert.deepEqual(normalizeEmergencyContact(contact), {
    name: "Contact Name",
    relationship: "Parent",
    phone: "+61412345678",
  });
  assert.equal(
    normalizeEmergencyContact({ ...contact, phone: "(02) 8000 0000" }).phone,
    "+61280000000",
  );
  assert.equal(
    normalizeEmergencyContact({ ...contact, phone: "+44 20 7123 4567" }).phone,
    "+442071234567",
  );
});
test("emergency contacts require a name, relationship and valid phone", () => {
  for (const field of ["name", "relationship", "phone"])
    assert.throws(() => normalizeEmergencyContact({ ...contact, [field]: "" }));
  assert.throws(() => normalizeEmergencyContact({ ...contact, phone: "123" }));
});
