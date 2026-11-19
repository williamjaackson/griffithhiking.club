import assert from "node:assert/strict";
import { test } from "node:test";
import { ed25519 } from "@noble/curves/ed25519.js";
import {
  signPass,
  verifyPass,
  encodeBase64Url,
  decodeBase64Url,
} from "./pass-credential.ts";
const privateKey = new Uint8Array(32).fill(7); // Test key only; never deployed.
const keys = [
  { id: "test", key: encodeBase64Url(ed25519.getPublicKey(privateKey)) },
];
const claims = {
  sub: "00000000-0000-4000-8000-000000000001",
  jti: "00000000-0000-4000-8000-000000000002",
  iat: 1700000000,
  exp: 1700003600,
};

test("the same server-issued claims produce identical app and Wallet barcodes", () => {
  const token = signPass(claims, "test", privateKey);
  assert.equal(signPass(claims, "test", privateKey), token);
  assert.deepEqual(verifyPass(token, keys, claims.iat), claims);
  assert.ok(token.length < 400);
  const payload = JSON.parse(
    new TextDecoder().decode(decodeBase64Url(token.split(".")[2])),
  );
  assert.deepEqual(Object.keys(payload).sort(), ["exp", "iat", "jti", "sub"]);
});

test("forged identity, altered expiry, wrong key, and unsigned legacy passes are rejected", () => {
  const token = signPass(claims, "test", privateKey);
  for (const changed of [
    { ...claims, sub: claims.jti },
    { ...claims, exp: claims.exp + 300 },
  ]) {
    const parts = token.split(".");
    parts[2] = encodeBase64Url(
      new TextEncoder().encode(JSON.stringify(changed)),
    );
    assert.throws(
      () => verifyPass(parts.join("."), keys, claims.iat),
      /verified/,
    );
  }
  assert.throws(() => verifyPass(token, [], claims.iat), /key unavailable/);
  assert.throws(
    () =>
      verifyPass(
        token,
        [
          {
            id: "test",
            key: encodeBase64Url(
              ed25519.getPublicKey(new Uint8Array(32).fill(8)),
            ),
          },
        ],
        claims.iat,
      ),
    /verified/,
  );
  assert.throws(
    () => verifyPass("https://griffithhiking.club/#f=Example&m=GHC-1234", keys),
    /Not a club/,
  );
});

test("offline verification enforces expiration and bounded clock skew", () => {
  const token = signPass(claims, "test", privateKey);
  assert.throws(() => verifyPass(token, keys, claims.exp), /expired/);
  assert.throws(
    () => verifyPass(token, keys, claims.iat - 301),
    /not valid yet/,
  );
  assert.deepEqual(verifyPass(token, keys, claims.iat - 300), claims);
  assert.throws(() => verifyPass(token, keys, Number.NaN), /clock/);
});

test("malformed and oversized QR inputs fail closed", () => {
  for (const token of [
    "",
    "GHC1.test.a.a",
    "GHC1.test.AAAA.AAAA",
    "x".repeat(2000),
    "GHC2.test.AAAA.AAAA",
  ]) {
    assert.throws(() => verifyPass(token, keys, claims.iat));
  }
  assert.throws(() => decodeBase64Url("AA=="));
  assert.throws(() => decodeBase64Url("AB"));
});

test("signed avatar hashes survive QR and receipt verification without accepting tampering", () => {
  const withAvatar = { ...claims, av: "a".repeat(64) };
  const token = signPass(withAvatar, "test", privateKey);
  assert.deepEqual(verifyPass(token, keys, claims.iat), withAvatar);
  assert.ok(token.length < 500, "avatar hash keeps the QR compact");
  const parts = token.split(".");
  parts[2] = encodeBase64Url(
    new TextEncoder().encode(
      JSON.stringify({ ...withAvatar, av: "b".repeat(64) }),
    ),
  );
  assert.throws(
    () => verifyPass(parts.join("."), keys, claims.iat),
    /verified/,
  );
  assert.throws(
    () =>
      signPass(
        { ...claims, av: "https://untrusted.test/avatar" },
        "test",
        privateKey,
      ),
    /Invalid trail pass/,
  );
  // Old saved passes remain valid while members fetch their updated pass online.
  assert.equal(
    verifyPass(signPass(claims, "test", privateKey), keys, claims.iat).av,
    undefined,
  );
});

test("signed accessory roles round-trip and cannot be changed independently", () => {
  for (const role of ["default", "admin", "manager", "priority"] as const) {
    const token = signPass(
      { ...claims, av: "a".repeat(64), role },
      "test",
      privateKey,
    );
    assert.equal(verifyPass(token, keys, claims.iat).role, role);
    assert.ok(token.length < 500);
    const parts = token.split(".");
    parts[2] = encodeBase64Url(
      new TextEncoder().encode(
        JSON.stringify({
          ...claims,
          av: "a".repeat(64),
          role: role === "admin" ? "default" : "admin",
        }),
      ),
    );
    assert.throws(
      () => verifyPass(parts.join("."), keys, claims.iat),
      /verified/,
    );
  }
  // External signed payloads must also obey the presentation-role vocabulary.
  const payload = encodeBase64Url(
    new TextEncoder().encode(JSON.stringify({ ...claims, role: "superuser" })),
  );
  const message = `GHC1.test.${payload}`;
  const token = `${message}.${encodeBase64Url(ed25519.sign(new TextEncoder().encode(message), privateKey))}`;
  assert.throws(
    () => verifyPass(token, keys, claims.iat),
    /Invalid trail pass/,
  );
  assert.equal(
    verifyPass(signPass(claims, "test", privateKey), keys, claims.iat).role,
    undefined,
  );
});
