import { stillOut, type StoredCheckIn } from "./checkin.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ed25519 } from "@noble/curves/ed25519.js";
import { encodeBase64Url, signPass } from "./pass-credential.ts";
import {
  signHostPermit,
  verifyHostPermit,
  signReceipt,
  signOnlineCheckout,
  verifyReceipt,
} from "./checkin-credential.ts";
import {
  createHello,
  createWelcome,
  verifyWelcome,
  secureChannel,
  messageFrames,
  frameReader,
} from "./nearby-protocol.ts";
const issuer = new Uint8Array(32).fill(7),
  device = new Uint8Array(32).fill(8),
  client = new Uint8Array(32).fill(9),
  host = new Uint8Array(32).fill(10);
const keys = [
  { id: "test", key: encodeBase64Url(ed25519.getPublicKey(issuer)) },
];
const now = 1700000000;
const sub = "00000000-0000-4000-8000-000000000001",
  event = "00000000-0000-4000-8000-000000000002",
  jti = "00000000-0000-4000-8000-000000000003";
const permit = signHostPermit(
  {
    sub,
    event,
    jti,
    iat: now,
    exp: now + 86400,
    device: encodeBase64Url(ed25519.getPublicKey(device)),
    title: "Test hike",
    start: "2026-11-17",
    kind: "hike",
    distanceKm: 8.5,
  },
  "test",
  issuer,
);
const pass = signPass({ sub, jti, iat: now, exp: now + 86400 }, "test", issuer);
const receipt = signReceipt(
  { id: jti, at: now + 10, method: "bluetooth", permit, pass },
  device,
);

test("offline receipts verify after reconnecting, while forged attendance is rejected", () => {
  assert.equal(verifyReceipt(receipt, keys, now + 2 * 86400).host.event, event);
  assert.throws(
    () => verifyReceipt({ ...receipt, at: now + 20 }, keys, now + 30),
    /verified/,
  );
  assert.throws(
    () =>
      verifyReceipt(
        signReceipt({ ...receipt, method: "qr" }, client),
        keys,
        now + 30,
      ),
    /verified/,
  );
  assert.throws(() => verifyHostPermit(permit, keys, now + 86400), /refresh/);
  assert.throws(() => verifyReceipt(receipt, keys, now - 400), /future/);
});

test("nearby handshake authenticates the organiser and binds both ephemeral keys", () => {
  const hello = createHello(client, new Uint8Array(16).fill(11), 180);
  const welcome = createWelcome(hello, host, device, permit);
  assert.equal(verifyWelcome(hello, welcome, keys, now).event, event);
  assert.throws(() =>
    verifyWelcome(
      { ...hello, nonce: encodeBase64Url(new Uint8Array(16).fill(12)) },
      welcome,
      keys,
      now,
    ),
  );
  assert.throws(() =>
    verifyWelcome(hello, { ...welcome, key: hello.key }, keys, now),
  );
  const a = secureChannel("client", client, hello, welcome),
    b = secureChannel("host", host, hello, welcome);
  const sealed = a.seal({ pass });
  assert.ok(!sealed.data.includes(pass));
  assert.deepEqual(b.open(sealed), { pass });
  assert.throws(() => b.open(sealed), /repeated/);
  assert.deepEqual(a.open(b.seal({ receipt })), { receipt });
  const altered = a.seal({ action: "sync" });
  assert.throws(() =>
    b.open({ ...altered, data: altered.data.slice(0, -4) + "AAAA" }),
  );
  assert.deepEqual(
    b.open(altered),
    { action: "sync" },
    "failed authentication does not consume the sequence",
  );
});

test("Bluetooth framing handles the minimum MTU, duplicates and out-of-order chunks", () => {
  const value = { records: Array.from({ length: 8 }, () => receipt) };
  const frames = messageFrames(value, 123, 1, 20),
    read = frameReader(123);
  assert.ok(frames.every((frame) => frame.length <= 20));
  assert.equal(read(messageFrames({ wrong: true }, 124, 1)[0]), null);
  assert.equal(read(frames[1]), null);
  assert.equal(read(frames[1]), null);
  let result;
  for (const frame of [...frames].reverse()) result = read(frame) ?? result;
  assert.deepEqual(result, { channel: 123, value });
  assert.throws(() => read(new Uint8Array(10)));
});

test("check-out intent is signed and cannot be stripped or added to a check-in", () => {
  const out = signReceipt({ ...receipt, action: "check-out" }, device);
  assert.equal(verifyReceipt(out, keys, now + 20).pass.sub, sub);
  assert.throws(
    () => verifyReceipt({ ...receipt, action: "check-out" }, keys, now + 20),
    /verified/,
  );
  const { action, ...stripped } = out;
  assert.throws(() => verifyReceipt(stripped, keys, now + 20), /verified/);
  assert.throws(
    () =>
      verifyReceipt(
        { ...out, action: "other" } as unknown as typeof out,
        keys,
        now + 20,
      ),
    /Invalid/,
  );
  const hello = createHello(client, new Uint8Array(16).fill(12), 20);
  const welcome = createWelcome(hello, host, device, permit, "check-out");
  assert.equal(verifyWelcome(hello, welcome, keys, now).event, event);
  const { action: mode, ...withoutMode } = welcome;
  assert.throws(() => verifyWelcome(hello, withoutMode, keys, now), /verified/);
});

test("still-out list excludes only a valid return for the same member and hike", () => {
  const entry: StoredCheckIn = {
    receipt,
    memberId: sub,
    eventId: event,
    status: "synced",
  };
  const out: StoredCheckIn = {
    ...entry,
    receipt: signReceipt({ ...receipt, action: "check-out" }, device),
    status: "pending",
  };
  assert.equal(stillOut([entry], [out]).length, 0);
  assert.equal(stillOut([entry], [{ ...out, status: "rejected" }]).length, 1);
  assert.equal(stillOut([entry], [{ ...out, eventId: jti }]).length, 1);
  assert.equal(stillOut([entry], [{ ...out, memberId: jti }]).length, 1);
  assert.equal(
    stillOut(
      [entry],
      [{ ...out, receipt: { ...out.receipt, at: receipt.at - 1 } }],
    ).length,
    1,
  );
  assert.equal(stillOut([{ ...entry, status: "rejected" }], []).length, 0);
});

test("online checkout is issuer-signed, bound to the original checkin, and works after offline credentials expire", () => {
  const online = signOnlineCheckout(
    {
      id: "00000000-0000-4000-8000-000000000009",
      at: now + 2 * 86400,
      method: "network",
      action: "check-out",
      permit,
      pass,
      checkInId: receipt.id,
      checkedInAt: receipt.at,
      kid: "test",
    },
    issuer,
  );
  assert.equal(verifyReceipt(online, keys, online.at).pass.sub, sub);
  for (const change of [
    { method: "qr" },
    { action: undefined },
    { at: online.at - 1 },
    { checkInId: "00000000-0000-4000-8000-000000000010" },
    { checkedInAt: now + 11 },
    { kid: "other" },
  ]) {
    assert.throws(() =>
      verifyReceipt({ ...online, ...change } as typeof online, keys, online.at),
    );
  }
  assert.throws(() => signReceipt(online, device));
  assert.throws(() =>
    verifyReceipt(signOnlineCheckout(online, device), keys, online.at),
  );
  assert.throws(() =>
    verifyReceipt(
      {
        ...receipt,
        method: "network",
        action: "check-out",
        checkInId: receipt.id,
        checkedInAt: receipt.at,
        kid: "test",
      },
      keys,
      now + 30,
    ),
  );
});

test("manual check-out is authorised by the scanner and cannot become a manual check-in", () => {
  const out = signReceipt(
    { ...receipt, method: "manual", action: "check-out" },
    device,
  );
  assert.equal(verifyReceipt(out, keys, now + 20).host.sub, sub);
  assert.throws(
    () => signReceipt({ ...receipt, method: "manual" }, device),
    /Invalid/,
  );
  assert.throws(
    () => verifyReceipt({ ...out, method: "qr" }, keys, now + 20),
    /verified/,
  );
});
