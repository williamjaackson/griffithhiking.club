import { ed25519 } from "@noble/curves/ed25519.js";
import {
  decodeBase64Url,
  encodeBase64Url,
  verifyPass,
  type PassPublicKey,
} from "./pass-credential.ts";

export interface HostClaims {
  sub: string;
  event: string;
  device: string;
  jti: string;
  iat: number;
  exp: number;
  title: string;
  start: string;
  kind: "hike" | "trip" | "social" | "meeting";
  distanceKm: number | null;
}
export interface CheckInReceipt {
  id: string;
  at: number;
  method: "qr" | "bluetooth" | "manual" | "network";
  // Absent on legacy check-ins. A check-out is bound into the signed body.
  action?: "check-out";
  permit: string;
  pass: string;
  signature: string;
  // Network check-outs are issuer-signed and tied to an existing check-in.
  checkInId?: string;
  checkedInAt?: number;
  kid?: string;
}
const encoder = new TextEncoder();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function hostClaims(value: unknown): HostClaims {
  if (!value || typeof value !== "object")
    throw new Error("Invalid check-in permit.");
  const c = value as HostClaims;
  if (
    ![c.sub, c.event, c.jti].every(
      (id) => typeof id === "string" && uuid.test(id),
    ) ||
    typeof c.device !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(c.device) ||
    decodeBase64Url(c.device).length !== 32 ||
    !Number.isSafeInteger(c.iat) ||
    !Number.isSafeInteger(c.exp) ||
    c.exp <= c.iat ||
    c.exp - c.iat > 7 * 86400 ||
    typeof c.title !== "string" ||
    c.title.length > 160 ||
    typeof c.start !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(c.start) ||
    !["hike", "trip", "social", "meeting"].includes(c.kind) ||
    (c.distanceKm !== null &&
      (typeof c.distanceKm !== "number" ||
        !Number.isFinite(c.distanceKm) ||
        c.distanceKm < 0 ||
        c.distanceKm > 10000))
  )
    throw new Error("Invalid check-in permit.");
  return {
    sub: c.sub,
    event: c.event,
    device: c.device,
    jti: c.jti,
    iat: c.iat,
    exp: c.exp,
    title: c.title,
    start: c.start,
    kind: c.kind,
    distanceKm: c.distanceKm,
  };
}
export function signHostPermit(
  claims: HostClaims,
  kid: string,
  privateKey: Uint8Array,
): string {
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(kid)) throw new Error("Invalid key ID.");
  const message = `GHC-HOST1.${kid}.${encodeBase64Url(encoder.encode(JSON.stringify(hostClaims(claims))))}`;
  return `${message}.${encodeBase64Url(ed25519.sign(encoder.encode(message), privateKey))}`;
}
export function verifyHostPermit(
  token: string,
  keys: readonly PassPublicKey[],
  now = Date.now() / 1000,
): HostClaims {
  if (typeof token !== "string" || token.length > 2048)
    throw new Error("Invalid check-in permit.");
  const parts = token.split(".");
  const key = keys.find((key) => key.id === parts[1]);
  if (parts.length !== 4 || parts[0] !== "GHC-HOST1" || !key)
    throw new Error("Unrecognised check-in device.");
  try {
    if (
      !ed25519.verify(
        decodeBase64Url(parts[3]),
        encoder.encode(parts.slice(0, 3).join(".")),
        decodeBase64Url(key.key),
        { zip215: false },
      )
    )
      throw new Error();
  } catch {
    throw new Error("Check-in device could not be verified.");
  }
  const claims = hostClaims(
    JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[2]))),
  );
  if (!Number.isFinite(now) || claims.iat > now + 300 || claims.exp <= now)
    throw new Error("This event needs an online refresh before check-in.");
  return claims;
}
function receiptBody(receipt: Omit<CheckInReceipt, "signature">): string {
  if (
    !receipt ||
    typeof receipt !== "object" ||
    !uuid.test(receipt.id) ||
    !Number.isSafeInteger(receipt.at) ||
    receipt.at < 0 ||
    !["qr", "bluetooth", "manual", "network"].includes(receipt.method) ||
    (receipt.method === "manual" && receipt.action !== "check-out") ||
    (receipt.action !== undefined && receipt.action !== "check-out") ||
    typeof receipt.permit !== "string" ||
    receipt.permit.length > 2048 ||
    typeof receipt.pass !== "string" ||
    receipt.pass.length > 1024
  )
    throw new Error("Invalid check-in record.");
  if (receipt.method === "network") {
    if (
      receipt.action !== "check-out" ||
      typeof receipt.checkInId !== "string" ||
      !uuid.test(receipt.checkInId) ||
      !Number.isSafeInteger(receipt.checkedInAt) ||
      receipt.checkedInAt! < 0 ||
      receipt.checkedInAt! > receipt.at ||
      typeof receipt.kid !== "string" ||
      !/^[A-Za-z0-9_-]{1,32}$/.test(receipt.kid)
    )
      throw new Error("Invalid online check-out record.");
  } else if (
    receipt.checkInId !== undefined ||
    receipt.checkedInAt !== undefined ||
    receipt.kid !== undefined
  ) {
    throw new Error("Invalid scanner receipt.");
  }
  return JSON.stringify({
    id: receipt.id,
    at: receipt.at,
    method: receipt.method,
    permit: receipt.permit,
    pass: receipt.pass,
    ...(receipt.action === "check-out" ? { action: receipt.action } : {}),
    ...(receipt.method === "network"
      ? {
          checkInId: receipt.checkInId,
          checkedInAt: receipt.checkedInAt,
          kid: receipt.kid,
        }
      : {}),
  });
}
export function signReceipt(
  receipt: Omit<CheckInReceipt, "signature">,
  devicePrivateKey: Uint8Array,
): CheckInReceipt {
  if (receipt.method === "network")
    throw new Error("Online check-out requires the issuer.");
  const signature = encodeBase64Url(
    ed25519.sign(
      encoder.encode(`GHC-CHECK1.${receiptBody(receipt)}`),
      devicePrivateKey,
    ),
  );
  return { ...receipt, signature };
}
export function signOnlineCheckout(
  receipt: Omit<CheckInReceipt, "signature">,
  issuerPrivateKey: Uint8Array,
): CheckInReceipt {
  if (receipt.method !== "network")
    throw new Error("Expected online check-out.");
  return {
    ...receipt,
    signature: encodeBase64Url(
      ed25519.sign(
        encoder.encode(`GHC-CHECKOUT1.${receiptBody(receipt)}`),
        issuerPrivateKey,
      ),
    ),
  };
}
export function verifyReceipt(
  receipt: CheckInReceipt,
  keys: readonly PassPublicKey[],
  now = Date.now() / 1000,
) {
  const message = receiptBody(receipt);
  if (!Number.isFinite(now) || receipt.at > now + 300)
    throw new Error("Check-in time is in the future.");
  const network = receipt.method === "network";
  const credentialTime = network ? receipt.checkedInAt! : receipt.at;
  const host = verifyHostPermit(receipt.permit, keys, credentialTime);
  const pass = verifyPass(receipt.pass, keys, credentialTime);
  try {
    if (
      !ed25519.verify(
        decodeBase64Url(receipt.signature),
        encoder.encode(
          `${network ? "GHC-CHECKOUT1" : "GHC-CHECK1"}.${message}`,
        ),
        decodeBase64Url(
          network
            ? (keys.find((key) => key.id === receipt.kid)?.key ?? "")
            : host.device,
        ),
        { zip215: false },
      )
    )
      throw new Error();
  } catch {
    throw new Error("Check-in record could not be verified.");
  }
  return { host, pass };
}
