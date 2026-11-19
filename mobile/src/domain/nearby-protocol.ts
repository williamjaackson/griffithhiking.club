import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import {
  decodeBase64Url,
  encodeBase64Url,
  type PassPublicKey,
} from "./pass-credential.ts";
import { verifyHostPermit, type HostClaims } from "./checkin-credential.ts";

export interface NearbyHello {
  type: "hello";
  nonce: string;
  key: string;
  frameSize: number;
}
export interface NearbyWelcome {
  type: "welcome";
  action?: "check-out";
  key: string;
  permit: string;
  signature: string;
}
export interface SealedMessage {
  type: "sealed";
  seq: number;
  data: string;
}
const utf8 = new TextEncoder();
function transcript(
  hello: NearbyHello,
  welcome: Pick<NearbyWelcome, "key" | "permit" | "action">,
) {
  return utf8.encode(
    JSON.stringify([
      "GHC-BLE1",
      hello.nonce,
      hello.key,
      welcome.key,
      welcome.permit,
      ...(welcome.action ? [welcome.action] : []),
    ]),
  );
}
export function createHello(
  privateKey: Uint8Array,
  nonce: Uint8Array,
  frameSize: number,
): NearbyHello {
  if (nonce.length !== 16) throw new Error("Invalid connection nonce.");
  return {
    type: "hello",
    nonce: encodeBase64Url(nonce),
    key: encodeBase64Url(x25519.getPublicKey(privateKey)),
    frameSize: Math.max(20, Math.min(180, frameSize)),
  };
}
export function createWelcome(
  hello: NearbyHello,
  ephemeralKey: Uint8Array,
  deviceKey: Uint8Array,
  permit: string,
  mode: "check-in" | "check-out" = "check-in",
): NearbyWelcome {
  validateHello(hello);
  const welcome = {
    type: "welcome" as const,
    ...(mode === "check-out" ? { action: "check-out" as const } : {}),
    key: encodeBase64Url(x25519.getPublicKey(ephemeralKey)),
    permit,
    signature: "",
  };
  welcome.signature = encodeBase64Url(
    ed25519.sign(transcript(hello, welcome), deviceKey),
  );
  return welcome;
}
export function validateHello(hello: NearbyHello) {
  if (
    !hello ||
    hello.type !== "hello" ||
    typeof hello.nonce !== "string" ||
    hello.nonce.length !== 22 ||
    decodeBase64Url(hello.nonce).length !== 16 ||
    typeof hello.key !== "string" ||
    hello.key.length !== 43 ||
    decodeBase64Url(hello.key).length !== 32 ||
    !Number.isInteger(hello.frameSize) ||
    hello.frameSize < 20 ||
    hello.frameSize > 180
  )
    throw new Error("Invalid Bluetooth handshake.");
}
export function verifyWelcome(
  hello: NearbyHello,
  welcome: NearbyWelcome,
  keys: readonly PassPublicKey[],
  now = Date.now() / 1000,
): HostClaims {
  validateHello(hello);
  if (
    !welcome ||
    welcome.type !== "welcome" ||
    (welcome.action !== undefined && welcome.action !== "check-out") ||
    typeof welcome.key !== "string" ||
    welcome.key.length !== 43
  )
    throw new Error("Invalid Bluetooth handshake.");
  const host = verifyHostPermit(welcome.permit, keys, now);
  if (
    !ed25519.verify(
      decodeBase64Url(welcome.signature),
      transcript(hello, welcome),
      decodeBase64Url(host.device),
      { zip215: false },
    )
  )
    throw new Error("Nearby organiser could not be verified.");
  return host;
}
export function secureChannel(
  role: "client" | "host",
  privateKey: Uint8Array,
  hello: NearbyHello,
  welcome: NearbyWelcome,
) {
  const remoteKey = decodeBase64Url(
    role === "client" ? welcome.key : hello.key,
  );
  const shared = x25519.getSharedSecret(privateKey, remoteKey);
  const hash = sha256(transcript(hello, welcome));
  const material = hkdf(
    sha256,
    shared,
    hash,
    utf8.encode("GHC-BLE1 channels"),
    64,
  );
  const sendKey = material.slice(
    role === "client" ? 0 : 32,
    role === "client" ? 32 : 64,
  );
  const receiveKey = material.slice(
    role === "client" ? 32 : 0,
    role === "client" ? 64 : 32,
  );
  let sent = 0,
    received = 0;
  function nonce(seq: number) {
    const result = new Uint8Array(12);
    new DataView(result.buffer).setUint32(8, seq);
    return result;
  }
  return {
    seal(value: unknown): SealedMessage {
      if (sent >= 0xffffffff) throw new Error("Reconnect to continue.");
      const bytes = utf8.encode(JSON.stringify(value));
      if (bytes.length > 48_000)
        throw new Error("Bluetooth message is too large.");
      const seq = sent++;
      return {
        type: "sealed",
        seq,
        data: encodeBase64Url(
          chacha20poly1305(sendKey, nonce(seq), hash).encrypt(bytes),
        ),
      };
    },
    open(message: SealedMessage): unknown {
      if (
        !message ||
        message.type !== "sealed" ||
        message.seq !== received ||
        typeof message.data !== "string" ||
        message.data.length > 65_000
      )
        throw new Error("Invalid or repeated Bluetooth message.");
      const plain = chacha20poly1305(receiveKey, nonce(received), hash).decrypt(
        decodeBase64Url(message.data),
      );
      const value: unknown = JSON.parse(new TextDecoder().decode(plain));
      received++;
      return value;
    },
  };
}

// Both roles use the same framing, including Android's minimum 20-byte payload.
// Channel IDs let each central ignore notifications broadcast for another peer.
export function messageFrames(
  value: unknown,
  channel: number,
  messageId: number,
  size = 20,
): Uint8Array[] {
  const bytes = utf8.encode(JSON.stringify(value));
  const capacity = Math.max(20, Math.min(180, size)) - 10;
  const count = Math.ceil(bytes.length / capacity);
  if (bytes.length > 65_536 || count > 65535)
    throw new Error("Bluetooth message is too large.");
  return Array.from({ length: count }, (_, index) => {
    const payload = bytes.slice(index * capacity, (index + 1) * capacity);
    const frame = new Uint8Array(10 + payload.length);
    const view = new DataView(frame.buffer);
    view.setUint32(0, channel);
    view.setUint16(4, messageId);
    view.setUint16(6, index);
    view.setUint16(8, count);
    frame.set(payload, 10);
    return frame;
  });
}
export function frameReader(channel?: number) {
  const pending = new Map<
    string,
    {
      created: number;
      count: number;
      parts: Map<number, Uint8Array>;
      size: number;
    }
  >();
  return (
    frame: Uint8Array,
    peer = "peer",
    now = Date.now(),
  ): { channel: number; value: unknown } | null => {
    for (const [key, value] of pending)
      if (now - value.created > 30_000) pending.delete(key);
    if (frame.length < 11 || frame.length > 180)
      throw new Error("Invalid Bluetooth frame.");
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    const id = view.getUint32(0),
      message = view.getUint16(4),
      index = view.getUint16(6),
      count = view.getUint16(8);
    if (channel !== undefined && id !== channel) return null;
    if (count === 0 || count > 6554 || index >= count)
      throw new Error("Invalid Bluetooth frame.");
    const key = `${peer}:${id}:${message}`;
    if (!pending.has(key)) {
      if (pending.size >= 12) throw new Error("Too many Bluetooth messages.");
      pending.set(key, { created: now, count, parts: new Map(), size: 0 });
    }
    const assembly = pending.get(key)!;
    if (assembly.count !== count) {
      pending.delete(key);
      throw new Error("Invalid Bluetooth frame sequence.");
    }
    assembly.created = now;
    if (!assembly.parts.has(index)) {
      assembly.parts.set(index, frame.slice(10));
      assembly.size += frame.length - 10;
    }
    if (assembly.size > 65_536) {
      pending.delete(key);
      throw new Error("Bluetooth message is too large.");
    }
    if (assembly.parts.size !== count) return null;
    const bytes = new Uint8Array(assembly.size);
    let offset = 0;
    for (let i = 0; i < count; i++) {
      const part = assembly.parts.get(i)!;
      bytes.set(part, offset);
      offset += part.length;
    }
    pending.delete(key);
    return { channel: id, value: JSON.parse(new TextDecoder().decode(bytes)) };
  };
}
