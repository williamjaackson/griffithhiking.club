import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canViewMemberDirectory,
  canEditEvents,
  canManageEventRegistrations,
  accountRole,
  memberRole,
  hasPriorityRegistration,
} from "./member-role.ts";

test("admin, manager and priority share registration priority without sharing admin authority", () => {
  for (const role of ["manager", "priority"] as const) {
    assert.equal(accountRole(role), role);
    assert.equal(hasPriorityRegistration({ role, isOfficer: false }), true);
  }
  assert.equal(memberRole({ role: "priority", isOfficer: true }), "admin");
  assert.equal(hasPriorityRegistration({ isOfficer: true }), true);
  assert.equal(
    hasPriorityRegistration({ role: "default", isOfficer: false }),
    false,
  );
  assert.equal(hasPriorityRegistration(null), false);
});

test("missing or unknown account roles never grant priority and role text cannot manufacture admin", () => {
  for (const value of [
    null,
    undefined,
    "admin",
    "owner",
    "__proto__",
    true,
    {},
  ]) {
    assert.equal(accountRole(value), "default");
  }
  assert.equal(accountRole(undefined, true), "admin");
});

test("only admins and managers can open the member directory", () => {
  assert.equal(canViewMemberDirectory({ isOfficer: true }), true);
  assert.equal(
    canViewMemberDirectory({ role: "manager", isOfficer: false }),
    true,
  );
  assert.equal(
    canViewMemberDirectory({ role: "priority", isOfficer: false }),
    false,
  );
  assert.equal(
    canViewMemberDirectory({ role: "default", isOfficer: false }),
    false,
  );
  assert.equal(canViewMemberDirectory(null), false);
});

test("registration management is available to managers and admins, not priority members", () => {
  assert.equal(canManageEventRegistrations({ isOfficer: true }), true);
  assert.equal(
    canManageEventRegistrations({ role: "manager", isOfficer: false }),
    true,
  );
  assert.equal(
    canManageEventRegistrations({ role: "priority", isOfficer: false }),
    false,
  );
  assert.equal(
    canManageEventRegistrations({ role: "default", isOfficer: false }),
    false,
  );
  assert.equal(canManageEventRegistrations(null), false);
});

test("event editing is available to admins and managers only", () => {
  assert.equal(canEditEvents({ isOfficer: true }), true);
  assert.equal(canEditEvents({ role: "manager", isOfficer: false }), true);
  assert.equal(canEditEvents({ role: "priority", isOfficer: false }), false);
  assert.equal(canEditEvents({ role: "default", isOfficer: false }), false);
  assert.equal(canEditEvents(null), false);
});
