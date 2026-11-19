import type { MemberRole } from "./member-role.ts";
import { ed25519 } from "@noble/curves/ed25519.js";

export interface PassClaims {
  sub: string;
  jti: string;
  iat: number;
  exp: number;
  av?: string; // Signed avatar seed; omitted only by older passes.
  role?: MemberRole; // Accessory presentation only; never grants permissions.
}
export interface PassPublicKey {
  id: string;
  key: string;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const keyId = /^[a-zA-Z0-9_-]{1,32}$/;
const encoder = new TextEncoder();

export function encodeBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
export function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1)
    throw new Error("Invalid pass encoding.");
  const bytes = Uint8Array.from(
    atob(value.replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
  if (encodeBase64Url(bytes) !== value)
    throw new Error("Invalid pass encoding.");
  return bytes;
}
function readClaims(value: unknown): PassClaims {
  if (!value || typeof value !== "object")
    throw new Error("Invalid trail pass.");
  const c = value as Partial<PassClaims>;
  if (
    typeof c.sub !== "string" ||
    !uuid.test(c.sub) ||
    typeof c.jti !== "string" ||
    !uuid.test(c.jti) ||
    typeof c.iat !== "number" ||
    !Number.isSafeInteger(c.iat) ||
    c.iat < 0 ||
    typeof c.exp !== "number" ||
    !Number.isSafeInteger(c.exp) ||
    c.exp <= c.iat ||
    c.exp - c.iat > 366 * 86400 ||
    (c.av !== undefined &&
      (typeof c.av !== "string" || !/^[0-9a-f]{64}$/.test(c.av))) ||
    (c.role !== undefined &&
      !["default", "admin", "manager", "priority"].includes(c.role))
  ) {
    throw new Error("Invalid trail pass.");
  }
  return {
    sub: c.sub,
    jti: c.jti,
    iat: c.iat,
    exp: c.exp,
    ...(c.av === undefined ? {} : { av: c.av }),
    ...(c.role === undefined ? {} : { role: c.role }),
  };
}

// Signing runs only on the backend. No private key is shipped with the app.
export function signPass(
  claims: PassClaims,
  signingKeyId: string,
  privateKey: Uint8Array,
): string {
  if (!keyId.test(signingKeyId)) throw new Error("Invalid signing key ID.");
  const payload = encodeBase64Url(
    encoder.encode(JSON.stringify(readClaims(claims))),
  );
  const message = `GHC1.${signingKeyId}.${payload}`;
  return `${message}.${encodeBase64Url(ed25519.sign(encoder.encode(message), privateKey))}`;
}

export function verifyPass(
  token: string,
  keys: readonly PassPublicKey[],
  now = Date.now() / 1000,
): PassClaims {
  if (typeof token !== "string" || token.length > 1024)
    throw new Error("Not a club trail pass.");
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "GHC1" || !keyId.test(parts[1]))
    throw new Error("Not a club trail pass.");
  const key = keys.find((candidate) => candidate.id === parts[1]);
  if (!key)
    throw new Error(
      "Pass signing key unavailable. Refresh this event while online.",
    );
  try {
    if (
      !ed25519.verify(
        decodeBase64Url(parts[3]),
        encoder.encode(parts.slice(0, 3).join(".")),
        decodeBase64Url(key.key),
        { zip215: false },
      )
    ) {
      throw new Error("Signature mismatch");
    }
  } catch {
    throw new Error("This trail pass could not be verified.");
  }
  const claims = readClaims(
    JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[2]))),
  );
  if (!Number.isFinite(now) || claims.iat > now + 300)
    throw new Error(
      "This trail pass is not valid yet. Check the device clock.",
    );
  if (claims.exp <= now)
    throw new Error(
      "This trail pass has expired. Ask the member to refresh their pass online.",
    );
  return claims;
}
