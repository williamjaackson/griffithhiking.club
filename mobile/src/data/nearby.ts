import { Platform } from "react-native";
import { getRandomBytes } from "expo-crypto";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { type PassPublicKey } from "../domain/pass-credential";
import {
  verifyHostPermit,
  verifyReceipt,
  type CheckInReceipt,
  type HostClaims,
} from "../domain/checkin-credential";
import {
  createHello,
  createWelcome,
  verifyWelcome,
  secureChannel,
  messageFrames,
  frameReader,
  type NearbyHello,
  type NearbyWelcome,
  type SealedMessage,
} from "../domain/nearby-protocol";
import type {
  AttendanceMode,
  PreparedHike,
  SavedPass,
} from "../domain/checkin";
import {
  importReceipts,
  recordPass,
  recordCheckOut,
  scannerKey,
  syncCheckIns,
} from "./checkin-store";

type Bluetooth = typeof import("munim-bluetooth");
const SERVICE = "47e64f31-0999-4bd7-9f3b-bfcb089463e0";
const WRITE = "47e64f32-0999-4bd7-9f3b-bfcb089463e0";
const NOTIFY = "47e64f33-0999-4bd7-9f3b-bfcb089463e0";
const fallback = "No nearby event found. Show your QR code to an organiser.";
const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
async function timed<T>(
  promise: Promise<T>,
  milliseconds = 12_000,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                "Bluetooth connection timed out. Use your QR code instead.",
              ),
            ),
          milliseconds,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function bluetooth(advertise = false): Promise<Bluetooth> {
  if (Platform.OS === "web")
    throw new Error(
      "Use the installed app for Bluetooth check-in, or show your QR code.",
    );
  const ble = await import("munim-bluetooth");
  if (
    !(await ble.requestBluetoothPermission(
      advertise ? ["scan", "connect", "advertise"] : ["scan", "connect"],
    ))
  )
    throw new Error(
      "Bluetooth permission is needed. You can still use your QR code.",
    );
  if (!(await ble.isBluetoothEnabled()))
    throw new Error("Turn on Bluetooth, or use your QR code.");
  return ble;
}
let centralBusy = false;
async function discover(ble: Bluetooth) {
  const devices = new Map<string, { id: string; rssi: number }>();
  const remove = ble.addDeviceFoundListener((device) =>
    devices.set(device.id, { id: device.id, rssi: device.rssi ?? -100 }),
  );
  let scanError: Error | undefined;
  const removeError = ble.addEventListener("scanFailed", (event) => {
    scanError = new Error(event.message);
  });
  try {
    ble.startScan({
      serviceUUIDs: [SERVICE],
      scanMode: "lowLatency",
      allowDuplicates: false,
    });
    await wait(5000);
    if (scanError) throw scanError;
  } finally {
    ble.stopScan();
    remove();
    removeError();
  }
  return [...devices.values()].sort((a, b) => b.rssi - a.rssi).slice(0, 5);
}
async function connectPeer(ble: Bluetooth, id: string, keys: PassPublicKey[]) {
  const privateKey = getRandomBytes(32),
    nonce = getRandomBytes(16);
  const channelId = new DataView(getRandomBytes(4).buffer).getUint32(0);
  const read = frameReader(channelId);
  let messageId = 0,
    closed = false;
  const inbox: unknown[] = [];
  let pending: ((value: unknown) => void) | undefined;
  const remove = ble.addEventListener("characteristicValueChanged", (event) => {
    if (
      event.deviceId !== id ||
      event.characteristicUUID.toLowerCase() !== NOTIFY
    )
      return;
    try {
      const frame = hexToBytes(event.value);
      if (
        frame.length < 11 ||
        new DataView(frame.buffer, frame.byteOffset).getUint32(0) !== channelId
      )
        return;
      // Native notification APIs resolve before delivery (especially Android).
      // Acknowledge each frame so the host paces and retries dropped packets.
      const ack = frame.slice(0, 10);
      new DataView(ack.buffer).setUint16(8, 0);
      void ble
        .writeCharacteristic(id, SERVICE, WRITE, bytesToHex(ack), "write")
        .catch(() => {});
      const decoded = read(frame);
      if (!decoded) return;
      if (pending) {
        const resolve = pending;
        pending = undefined;
        resolve(decoded.value);
      } else if (inbox.length < 16) inbox.push(decoded.value);
    } catch {
      /* An incomplete or unrelated notification cannot confirm check-in. */
    }
  });
  const next = () =>
    timed(
      inbox.length
        ? Promise.resolve(inbox.shift())
        : new Promise<unknown>((resolve) => {
            pending = resolve;
          }),
      90_000,
    );
  function close() {
    closed = true;
    pending = undefined;
    remove();
    ble.disconnect(id);
  }
  try {
    await timed(ble.connect(id));
    if (Platform.OS === "android")
      await timed(ble.requestMTU(id, 185), 4000).catch(() => 20);
    await timed(ble.discoverServices(id));
    await timed(ble.subscribeToCharacteristic(id, SERVICE, NOTIFY));
    const size = Math.min(
      180,
      await ble.getMaximumWriteLength(id, "withoutResponse").catch(() => 20),
    );
    const hello = createHello(privateKey, nonce, size);
    async function send(value: unknown) {
      if (closed || messageId > 65535)
        throw new Error("Bluetooth connection closed.");
      for (const frame of messageFrames(value, channelId, messageId++, size))
        await timed(
          ble.writeCharacteristic(
            id,
            SERVICE,
            WRITE,
            bytesToHex(frame),
            "write",
          ),
          6000,
        );
    }
    await send(hello);
    const welcome = (await next()) as NearbyWelcome;
    const host = verifyWelcome(hello, welcome, keys);
    const channel = secureChannel("client", privateKey, hello, welcome);
    return {
      host,
      hello,
      welcome,
      close,
      async request(value: unknown): Promise<Record<string, unknown>> {
        await send(channel.seal(value));
        const message = channel.open((await next()) as SealedMessage);
        if (!message || typeof message !== "object")
          throw new Error("Invalid response from check-in device.");
        const reply = message as Record<string, unknown>;
        if (reply.type === "error")
          throw new Error(
            typeof reply.message === "string"
              ? reply.message
              : "Check-in was not accepted.",
          );
        return reply;
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
export async function nearbyCheckIn(
  owner: string,
  pass: SavedPass,
  options: { mode?: AttendanceMode; eventId?: string } = {},
): Promise<{ receipt: CheckInReceipt; host: HostClaims }> {
  const mode = options.mode ?? "check-in";
  if (centralBusy) throw new Error("A nearby connection is already running.");
  centralBusy = true;
  try {
    const ble = await bluetooth();
    const devices = await discover(ble);
    let error: unknown = new Error(fallback);
    for (const device of devices) {
      let peer: Awaited<ReturnType<typeof connectPeer>> | undefined;
      try {
        peer = await connectPeer(ble, device.id, pass.keys);
        if ((peer.welcome.action ?? "check-in") !== mode)
          throw new Error(
            `The nearby organiser is not accepting ${mode}s. Use your QR code.`,
          );
        if (options.eventId && peer.host.event !== options.eventId)
          throw new Error(
            "This nearby organiser is scanning a different event. Use your QR code.",
          );
        const reply = await peer.request({
          type: mode === "check-out" ? "checkout" : "checkin",
          pass: pass.barcode,
        });
        if (
          reply.type !== (mode === "check-out" ? "checked-out" : "checked-in")
        )
          throw new Error(
            `${mode === "check-out" ? "Check-out" : "Check-in"} was not confirmed. Use your QR code.`,
          );
        const receipt = reply.receipt as CheckInReceipt;
        const verified = verifyReceipt(receipt, pass.keys);
        if (
          verified.pass.sub !== owner ||
          verified.host.event !== peer.host.event ||
          (receipt.action ?? "check-in") !== mode
        )
          throw new Error("Attendance confirmation does not match.");
        await importReceipts(owner, [receipt], pass.keys);
        void syncCheckIns(owner).catch(() => {});
        return { receipt, host: verified.host };
      } catch (cause) {
        error = cause;
      } finally {
        peer?.close();
      }
    }
    throw error;
  } finally {
    centralBusy = false;
  }
}

export async function startNearbyHost(
  owner: string,
  snapshot: PreparedHike,
  onActivity: () => void = () => {},
  getSnapshot: () => PreparedHike = () => snapshot,
  getMode: () => AttendanceMode = () => "check-in",
): Promise<() => void> {
  const authority = verifyHostPermit(snapshot.permit, snapshot.keys);
  const device = await scannerKey(owner);
  if (authority.sub !== owner || authority.device !== device.publicKey)
    throw new Error("Prepare this event again before opening check-in.");
  const ble = await bluetooth(true);
  type Session = {
    hello: NearbyHello;
    welcome: NearbyWelcome;
    channel: ReturnType<typeof secureChannel>;
    channelId: number;
    messageId: number;
    lastSeen: number;
    work: Promise<void>;
  };
  const sessions = new Map<string, Session>();
  const read = frameReader();
  let stopped = false;
  let notifications = Promise.resolve();
  const acknowledgements = new Map<string, () => void>();
  function send(session: Session, value: unknown) {
    const work = notifications.then(async () => {
      if (stopped) return;
      if (session.messageId > 65535) throw new Error("Reconnect to continue.");
      for (const frame of messageFrames(
        value,
        session.channelId,
        session.messageId++,
        session.hello.frameSize,
      )) {
        if (stopped) return;
        const ack = frame.slice(0, 10);
        new DataView(ack.buffer).setUint16(8, 0);
        const key = bytesToHex(ack);
        let delivered = false;
        for (let attempt = 0; attempt < 3 && !delivered; attempt++) {
          const received = new Promise<void>((resolve) =>
            acknowledgements.set(key, resolve),
          );
          try {
            await ble.updateCharacteristicValue(
              SERVICE,
              NOTIFY,
              bytesToHex(frame),
              true,
            );
            await timed(received, 1500);
            delivered = true;
          } catch (error) {
            if (attempt === 2) throw error;
          } finally {
            acknowledgements.delete(key);
          }
        }
      }
    });
    notifications = work.catch(() => {});
    return work;
  }
  async function handle(session: Session, raw: unknown) {
    const current = getSnapshot();
    verifyHostPermit(current.permit, current.keys);
    const value = session.channel.open(raw as SealedMessage);
    if (!value || typeof value !== "object")
      throw new Error("Invalid request.");
    const message = value as Record<string, unknown>;
    let reply: unknown;
    if (message.type === "checkin" || message.type === "checkout") {
      const mode = message.type === "checkout" ? "check-out" : "check-in";
      if (mode !== getMode() || mode !== (session.welcome.action ?? "check-in"))
        throw new Error(
          `Nearby ${mode} is closed. Ask the organiser to switch modes.`,
        );
      if (typeof message.pass !== "string")
        throw new Error("Invalid trail pass.");
      const receipt = await (
        mode === "check-out" ? recordCheckOut : recordPass
      )(owner, current, message.pass, "bluetooth");
      reply = {
        type: mode === "check-out" ? "checked-out" : "checked-in",
        receipt,
      };
      onActivity();
      void syncCheckIns(owner).catch(() => {});
    } else throw new Error("Unknown check-in request.");
    await send(session, session.channel.seal(reply));
  }
  const remove = ble.addEventListener("peripheralWriteRequest", (event) => {
    if (stopped || event.characteristicUUID.toLowerCase() !== WRITE) return;
    try {
      const frame = hexToBytes(event.value);
      if (
        frame.length === 10 &&
        new DataView(frame.buffer, frame.byteOffset).getUint16(8) === 0
      ) {
        const session = sessions.get(event.centralId);
        if (
          session &&
          new DataView(frame.buffer, frame.byteOffset).getUint32(0) ===
            session.channelId
        )
          acknowledgements.get(bytesToHex(frame))?.();
        return;
      }
      const result = read(frame, event.centralId);
      if (!result) return;
      const value = result.value as { type?: string };
      if (value?.type === "hello") {
        for (const [id, session] of sessions)
          if (Date.now() - session.lastSeen > 60_000) sessions.delete(id);
        if (sessions.size >= 6 && !sessions.has(event.centralId)) return;
        const hello = value as NearbyHello,
          ephemeral = getRandomBytes(32);
        const welcome = createWelcome(
          hello,
          ephemeral,
          device.secret,
          getSnapshot().permit,
          getMode(),
        );
        const session: Session = {
          hello,
          welcome,
          channel: secureChannel("host", ephemeral, hello, welcome),
          channelId: result.channel,
          messageId: 0,
          lastSeen: Date.now(),
          work: Promise.resolve(),
        };
        sessions.set(event.centralId, session);
        session.work = send(session, welcome).catch(() => {
          sessions.delete(event.centralId);
        });
      } else {
        const session = sessions.get(event.centralId);
        if (!session || session.channelId !== result.channel) return;
        session.lastSeen = Date.now();
        session.work = session.work
          .then(() => handle(session, value))
          .catch(async (error) => {
            try {
              await send(
                session,
                session.channel.seal({
                  type: "error",
                  message:
                    error instanceof Error
                      ? error.message
                      : "Check-in could not be saved.",
                }),
              );
            } catch {
              sessions.delete(event.centralId);
            }
          });
      }
    } catch {
      /* Ignore malformed broadcasts; only authenticated messages may write. */
    }
  });
  const removeUnsub = ble.addEventListener("peripheralUnsubscribed", (event) =>
    sessions.delete(event.centralId),
  );
  try {
    ble.setServices([
      {
        uuid: SERVICE,
        characteristics: [
          { uuid: WRITE, properties: ["write"], value: "" },
          { uuid: NOTIFY, properties: ["notify"], value: "" },
        ],
      },
    ]);
    await new Promise<void>((resolve, reject) => {
      let done = false;
      const finish = (error?: Error) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        started();
        failed();
        if (error) reject(error);
        else resolve();
      };
      const started = ble.addEventListener("advertisingStarted", () =>
        finish(),
      );
      const failed = ble.addEventListener("advertisingStartFailed", (event) =>
        finish(
          new Error(
            event.message ?? event.error ?? "Bluetooth advertising failed.",
          ),
        ),
      );
      const timer = setTimeout(
        () => finish(new Error("Bluetooth check-in could not start.")),
        8000,
      );
      try {
        ble.startAdvertising({
          serviceUUIDs: [SERVICE],
          localName: "GHC Check-in",
        });
      } catch (error) {
        finish(
          error instanceof Error
            ? error
            : new Error("Bluetooth check-in could not start."),
        );
      }
    });
  } catch (error) {
    stopped = true;
    remove();
    removeUnsub();
    ble.stopAdvertising();
    throw error;
  }
  return () => {
    stopped = true;
    remove();
    removeUnsub();
    sessions.clear();
    ble.stopAdvertising();
  };
}
