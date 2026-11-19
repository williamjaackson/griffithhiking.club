import { getRandomBytes, randomUUID } from "expo-crypto";
import { ed25519 } from "@noble/curves/ed25519.js";
import {
  encodeBase64Url,
  decodeBase64Url,
  verifyPass,
  type PassPublicKey,
} from "../domain/pass-credential";
import {
  verifyHostPermit,
  verifyReceipt,
  signReceipt,
  type CheckInReceipt,
} from "../domain/checkin-credential";
import {
  preferredCheckIn,
  preferredCheckOut,
  type PreparedHike,
  type SavedPass,
  type StoredCheckIn,
  type CheckInRemoval,
} from "../domain/checkin";
import { localStore } from "./local-store";
import { secureCache } from "./secure-cache";
import { checkinApi } from "./checkin-api";
const listeners = new Set<() => void>();
export function subscribeCheckIns(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function changed() {
  for (const listener of listeners) listener();
}
let operations = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const task = operations.then(work);
  operations = task.then(
    () => {},
    () => {},
  );
  return task;
}
let keyOperations = Promise.resolve();
export function scannerKey(owner: string) {
  const task = keyOperations.then(() => loadScannerKey(owner));
  keyOperations = task.then(
    () => {},
    () => {},
  );
  return task;
}
async function loadScannerKey(owner: string) {
  const key = `ghc.device.${owner}`;
  let value = await secureCache.getItem(key);
  if (!value) {
    value = encodeBase64Url(getRandomBytes(32));
    await secureCache.setItem(key, value);
  }
  const secret = decodeBase64Url(value);
  return { secret, publicKey: encodeBase64Url(ed25519.getPublicKey(secret)) };
}
export async function savedPass(owner: string): Promise<SavedPass | null> {
  const value = await secureCache.getItem(`ghc.pass.${owner}`);
  return value ? JSON.parse(value) : null;
}
export async function refreshPass(owner: string): Promise<SavedPass> {
  const value = await checkinApi<SavedPass>({ action: "pass" });
  if (verifyPass(value.barcode, value.keys).sub !== owner)
    throw new Error("Pass account does not match.");
  await secureCache.setItem(`ghc.pass.${owner}`, JSON.stringify(value));
  await localStore.set(`${owner}/keys`, JSON.stringify(value.keys));
  changed();
  return value;
}
export async function issuerKeys(owner: string): Promise<PassPublicKey[]> {
  return JSON.parse((await localStore.get(`${owner}/keys`)) ?? "[]");
}
export async function preparedHike(
  owner: string,
  eventId: string,
): Promise<PreparedHike | null> {
  const value = await localStore.get(`${owner}/hike/${eventId}`);
  return value ? JSON.parse(value) : null;
}
export async function preparedHikes(owner: string): Promise<PreparedHike[]> {
  return (await localStore.list(`${owner}/hike/`)).map((row) =>
    JSON.parse(row.value),
  );
}
export async function checkIns(
  owner: string,
  eventId?: string,
): Promise<StoredCheckIn[]> {
  const removals = await checkInRemovals(owner, eventId);
  return (
    await localStore.list(`${owner}/checkin/${eventId ? `${eventId}/` : ""}`)
  )
    .map((row): StoredCheckIn => JSON.parse(row.value))
    .filter(
      (record) =>
        !removals.some(
          (r) =>
            r.status !== "rejected" &&
            r.memberId === record.memberId &&
            r.eventId === record.eventId &&
            r.at >= record.receipt.at,
        ),
    );
}
export async function checkOuts(
  owner: string,
  eventId?: string,
): Promise<StoredCheckIn[]> {
  const removals = [
    ...(await checkInRemovals(owner, eventId)),
    ...(await checkOutRemovals(owner, eventId)),
  ];
  return (
    await localStore.list(`${owner}/checkout/${eventId ? eventId + "/" : ""}`)
  )
    .map((row): StoredCheckIn => JSON.parse(row.value))
    .filter(
      (record) =>
        !removals.some(
          (r) =>
            r.status !== "rejected" &&
            r.eventId === record.eventId &&
            r.memberId === record.memberId &&
            r.at >= record.receipt.at,
        ),
    );
}
export async function checkInRemovals(
  owner: string,
  eventId?: string,
): Promise<CheckInRemoval[]> {
  return (
    await localStore.list(`${owner}/removal/${eventId ? `${eventId}/` : ""}`)
  ).map((row) => JSON.parse(row.value));
}
export async function checkOutRemovals(
  owner: string,
  eventId?: string,
): Promise<CheckInRemoval[]> {
  return (
    await localStore.list(
      `${owner}/checkout-removal/${eventId ? `${eventId}/` : ""}`,
    )
  ).map((row) => JSON.parse(row.value));
}
export async function removeCheckOut(
  owner: string,
  snapshot: PreparedHike,
  record: StoredCheckIn,
) {
  const permit = verifyHostPermit(snapshot.permit, snapshot.keys);
  const device = await scannerKey(owner);
  if (
    permit.sub !== owner ||
    permit.event !== record.eventId ||
    permit.device !== device.publicKey ||
    record.receipt.action !== "check-out"
  )
    throw new Error("Prepare this event before changing check-outs.");
  const removal: CheckInRemoval = {
    id: randomUUID(),
    eventId: record.eventId,
    memberId: record.memberId,
    at: record.receipt.at,
    status: "pending",
  };
  await serial(async () => {
    const key = `${owner}/checkout-removal/${record.eventId}/${record.memberId}`;
    const raw = await localStore.get(key);
    const previous: CheckInRemoval | null = raw ? JSON.parse(raw) : null;
    if (previous && previous.status !== "rejected" && previous.at >= removal.at)
      return;
    await localStore.set(key, JSON.stringify(removal));
  });
  changed();
}
export async function removeCheckIn(
  owner: string,
  snapshot: PreparedHike,
  record: StoredCheckIn,
) {
  const now = Math.floor(Date.now() / 1000);
  const permit = verifyHostPermit(snapshot.permit, snapshot.keys, now);
  const device = await scannerKey(owner);
  if (
    permit.sub !== owner ||
    permit.event !== record.eventId ||
    permit.device !== device.publicKey
  )
    throw new Error("Prepare this event before deleting check-ins.");
  const out = (await checkOuts(owner, record.eventId)).find(
    (r) => r.memberId === record.memberId && r.status !== "rejected",
  );
  const removal: CheckInRemoval = {
    id: randomUUID(),
    eventId: record.eventId,
    memberId: record.memberId,
    at: Math.max(now, record.receipt.at, out?.receipt.at ?? 0),
    status: "pending",
  };
  await serial(() =>
    localStore.set(
      `${owner}/removal/${removal.eventId}/${removal.memberId}`,
      JSON.stringify(removal),
    ),
  );
  changed();
}
async function storeServerRemoval(
  owner: string,
  removal: Omit<CheckInRemoval, "status">,
  checkout = false,
) {
  const key = `${owner}/${checkout ? "checkout-removal" : "removal"}/${removal.eventId}/${removal.memberId}`;
  const raw = await localStore.get(key);
  const current: CheckInRemoval | undefined = raw ? JSON.parse(raw) : undefined;
  if (
    current &&
    current.status !== "rejected" &&
    (current.at > removal.at ||
      (current.at === removal.at && current.status === "synced"))
  )
    return false;
  await localStore.set(
    key,
    JSON.stringify({
      ...removal,
      status: "synced",
      // Keep an unsuccessful newer action visible while restoring the last
      // server-accepted cutoff. A retry must not resurrect an older return.
      ...(current?.status === "rejected" &&
      current.at > removal.at &&
      current.error
        ? { error: current.error }
        : {}),
    }),
  );
  return true;
}
async function syncRemovals(owner: string, checkout = false) {
  const pending = (
    await (checkout ? checkOutRemovals : checkInRemovals)(owner)
  ).filter((r) => r.status === "pending");
  // Even an empty queue fetches deletions made by another authorised scanner.
  for (let offset = 0; offset < Math.max(1, pending.length); offset += 25) {
    const batch = pending.slice(offset, offset + 25);
    const reply = await checkinApi<{
      results: {
        id: string;
        status: "accepted" | "rejected";
        error?: string;
      }[];
      removals: Omit<CheckInRemoval, "status">[];
    }>({
      action: checkout ? "checkout-removals" : "removals",
      removals: batch,
    });
    let updated = false;
    await serial(async () => {
      for (const result of reply.results) {
        const intent = batch.find((r) => r.id === result.id);
        if (!intent) continue;
        const key = `${owner}/${checkout ? "checkout-removal" : "removal"}/${intent.eventId}/${intent.memberId}`;
        const raw = await localStore.get(key);
        if (!raw) continue;
        const current: CheckInRemoval = JSON.parse(raw);
        if (current.id !== intent.id) continue;
        await localStore.set(
          key,
          JSON.stringify({
            ...current,
            status: result.status === "accepted" ? "synced" : "rejected",
            error: result.error,
          }),
        );
        updated = true;
      }
      for (const removal of reply.removals) {
        if (await storeServerRemoval(owner, removal, checkout)) updated = true;
      }
    });
    if (updated) changed();
  }
}
const preparing = new Map<string, Promise<PreparedHike>>();
export async function ensureHikePrepared(
  owner: string,
  eventId: string,
): Promise<PreparedHike> {
  const cached = await preparedHike(owner, eventId);
  if (cached && cached.preparedAt > Date.now() / 1000 - 60) {
    try {
      verifyHostPermit(cached.permit, cached.keys);
      return cached;
    } catch {
      /* Renew expired credentials. */
    }
  }
  const key = `${owner}/${eventId}`;
  const existing = preparing.get(key);
  if (existing) return existing;
  const work = prepareHike(owner, eventId)
    .catch(async (error) => {
      if (error?.status === 403) {
        await localStore.remove(`${owner}/hike/${eventId}`);
        changed();
      }
      throw error;
    })
    .finally(() => preparing.delete(key));
  preparing.set(key, work);
  return work;
}
export async function prepareHike(
  owner: string,
  eventId: string,
): Promise<PreparedHike> {
  const key = await scannerKey(owner);
  const snapshot = await checkinApi<PreparedHike>({
    action: "prepare",
    eventId,
    devicePublicKey: key.publicKey,
  });
  const permit = verifyHostPermit(snapshot.permit, snapshot.keys);
  if (
    permit.sub !== owner ||
    permit.event !== eventId ||
    permit.device !== key.publicKey
  )
    throw new Error("Scanner preparation does not match.");
  snapshot.members = snapshot.members.map((member) => ({
    ...member,
    isOfficer: member.role === "admin",
  }));
  await localStore.set(`${owner}/keys`, JSON.stringify(snapshot.keys));
  await localStore.set(`${owner}/hike/${eventId}`, JSON.stringify(snapshot));
  await serial(async () => {
    for (const removal of snapshot.removals ?? [])
      await storeServerRemoval(owner, removal);
    for (const removal of snapshot.checkoutRemovals ?? [])
      await storeServerRemoval(owner, removal, true);
  });
  await importReceipts(
    owner,
    [...snapshot.receipts, ...(snapshot.checkouts ?? [])],
    snapshot.keys,
    eventId,
    "synced",
  );
  changed();
  return snapshot;
}
export async function importReceipts(
  owner: string,
  receipts: CheckInReceipt[],
  keys: PassPublicKey[],
  eventId?: string,
  status: StoredCheckIn["status"] = "pending",
) {
  if (receipts.length > 1000) throw new Error("Too many check-in records.");
  const validated = receipts.map((receipt) => {
    const { host, pass } = verifyReceipt(receipt, keys);
    if (eventId && host.event !== eventId)
      throw new Error("Check-in belongs to another event.");
    if (!eventId && pass.sub !== owner)
      throw new Error("Check-in belongs to another member.");
    return {
      receipt,
      memberId: pass.sub,
      avatarSeed: pass.av,
      avatarRole: pass.role,
      eventId: host.event,
      status: receipt.method === "network" ? "synced" : status,
    } satisfies StoredCheckIn;
  });
  await serial(async () => {
    const removals = await checkInRemovals(owner, eventId);
    const checkoutRemovals = await checkOutRemovals(owner, eventId);
    for (const record of validated) {
      const cutoff = Math.max(
        -1,
        ...[
          ...removals,
          ...(record.receipt.action === "check-out" ? checkoutRemovals : []),
        ]
          .filter(
            (r) =>
              r.status !== "rejected" &&
              r.eventId === record.eventId &&
              r.memberId === record.memberId,
          )
          .map((r) => r.at),
      );
      if (record.receipt.at <= cutoff) continue;
      const key = `${owner}/${record.receipt.action === "check-out" ? "checkout" : "checkin"}/${record.eventId}/${record.memberId}`;
      const old = await localStore.get(key);
      const previous: StoredCheckIn | undefined = old
        ? JSON.parse(old)
        : undefined;
      const merged = (
        record.receipt.action === "check-out"
          ? preferredCheckOut
          : preferredCheckIn
      )(
        previous && previous.receipt.at > cutoff ? previous : undefined,
        record,
      );
      await localStore.set(key, JSON.stringify(merged));
    }
  });
  changed();
}
export async function recordPass(
  owner: string,
  snapshot: PreparedHike,
  barcode: string,
  method: "qr" | "bluetooth",
): Promise<CheckInReceipt> {
  return serial(async () => {
    const removal = (await checkInRemovals(owner, snapshot.event.id)).find(
      (r) =>
        r.status !== "rejected" &&
        r.memberId === verifyPass(barcode, snapshot.keys).sub,
    );
    const now = Math.max(
      Math.floor(Date.now() / 1000),
      (removal?.at ?? -1) + 1,
    );
    const authority = verifyHostPermit(snapshot.permit, snapshot.keys, now);
    if (authority.sub !== owner || authority.event !== snapshot.event.id)
      throw new Error("This event is not prepared for your account.");
    const pass = verifyPass(barcode, snapshot.keys, now);
    if (snapshot.revokedPasses.includes(pass.jti))
      throw new Error("This trail pass has been revoked.");
    if (
      pass.sub !== owner &&
      !snapshot.members.some((member) => member.id === pass.sub)
    )
      throw new Error(
        "This member is not confirmed for this event. Refresh the event when online if their registration changed.",
      );
    const key = `${owner}/checkin/${snapshot.event.id}/${pass.sub}`;
    const existing = await localStore.get(key);
    const previous: StoredCheckIn | undefined = existing
      ? JSON.parse(existing)
      : undefined;
    const out = (await checkOuts(owner, snapshot.event.id)).find(
      (r) => r.memberId === pass.sub && r.status !== "rejected",
    );
    if (out && (!previous || out.receipt.at >= previous.receipt.at))
      throw new Error("This member has already checked out of this event.");
    if (previous) {
      if (
        previous.status !== "rejected" &&
        previous.receipt.at > (removal?.at ?? -1)
      )
        return previous.receipt;
      if (
        previous.status === "rejected" &&
        previous.receipt.permit === snapshot.permit
      )
        throw new Error("Refresh this event before retrying this check-in.");
    }
    const device = await scannerKey(owner);
    if (device.publicKey !== authority.device)
      throw new Error("Prepare this event again on this device.");
    const receipt = signReceipt(
      {
        id: randomUUID(),
        at: now,
        method,
        permit: snapshot.permit,
        pass: barcode,
      },
      device.secret,
    );
    verifyReceipt(receipt, snapshot.keys);
    const record: StoredCheckIn = {
      receipt,
      memberId: pass.sub,
      avatarSeed: pass.av,
      avatarRole: pass.role,
      eventId: snapshot.event.id,
      status: "pending",
    };
    await localStore.set(key, JSON.stringify(record));
    changed();
    return receipt;
  });
}
export async function recordCheckOut(
  owner: string,
  snapshot: PreparedHike,
  barcode: string,
  method: "qr" | "bluetooth" | "manual",
): Promise<CheckInReceipt> {
  return serial(async () => {
    const now = Math.floor(Date.now() / 1000);
    const authority = verifyHostPermit(snapshot.permit, snapshot.keys, now);
    const pass = verifyPass(barcode, snapshot.keys, now);
    const device = await scannerKey(owner);
    if (
      authority.sub !== owner ||
      authority.event !== snapshot.event.id ||
      authority.device !== device.publicKey
    )
      throw new Error("Prepare this event before checking people out.");
    if (snapshot.revokedPasses.includes(pass.jti))
      throw new Error("This trail pass has been revoked.");
    const checked = (await checkIns(owner, snapshot.event.id)).find(
      (r) => r.memberId === pass.sub && r.status !== "rejected",
    );
    const previous = (await checkOuts(owner, snapshot.event.id)).find(
      (r) => r.memberId === pass.sub && r.status !== "rejected",
    );
    if (previous && (!checked || previous.receipt.at >= checked.receipt.at))
      return previous.receipt;
    const removal = [
      ...(await checkInRemovals(owner, snapshot.event.id)),
      ...(await checkOutRemovals(owner, snapshot.event.id)),
    ]
      .filter((r) => r.memberId === pass.sub && r.status !== "rejected")
      .sort((a, b) => b.at - a.at)[0];
    const receipt = signReceipt(
      {
        id: randomUUID(),
        at: Math.max(now, checked?.receipt.at ?? 0, (removal?.at ?? -1) + 1),
        method,
        action: "check-out",
        permit: snapshot.permit,
        pass: barcode,
      },
      device.secret,
    );
    verifyReceipt(receipt, snapshot.keys);
    await localStore.set(
      `${owner}/checkout/${authority.event}/${pass.sub}`,
      JSON.stringify({
        receipt,
        memberId: pass.sub,
        eventId: authority.event,
        avatarSeed: pass.av,
        avatarRole: pass.role,
        status: "pending",
      } satisfies StoredCheckIn),
    );
    changed();
    return receipt;
  });
}
export async function recordOwnCheckOut(owner: string, snapshot: PreparedHike) {
  const pass = await savedPass(owner);
  if (!pass) throw new Error("Load your trail pass first.");
  return recordCheckOut(owner, snapshot, pass.barcode, "qr");
}
// Opening the scanner consumes the organiser's own signed QR credential.
// No radio/camera round-trip is required, and the same event/member queue key
// makes repeated opens and later uploads idempotent.
export async function recordOwnCheckIn(owner: string, snapshot: PreparedHike) {
  const existing = (await checkIns(owner, snapshot.event.id)).find(
    (record) => record.memberId === owner && record.status !== "rejected",
  );
  if (existing) return existing.receipt;
  let pass = await savedPass(owner).catch(() => null);
  try {
    if (!pass || verifyPass(pass.barcode, snapshot.keys).sub !== owner)
      throw new Error();
  } catch {
    try {
      pass = await refreshPass(owner);
    } catch {
      throw new Error(
        "Connect once to load your trail pass and check yourself in.",
      );
    }
  }
  return recordPass(owner, snapshot, pass!.barcode, "qr");
}
const syncing = new Map<string, Promise<void>>();
const syncAgain = new Set<string>();
export function syncCheckIns(owner: string): Promise<void> {
  const existing = syncing.get(owner);
  if (existing) {
    syncAgain.add(owner);
    return existing;
  }
  const work = (async () => {
    do {
      syncAgain.delete(owner);
      await uploadCheckIns(owner);
      await refreshOwnAttendance(owner);
    } while (syncAgain.has(owner));
  })().finally(() => {
    syncing.delete(owner);
    syncAgain.delete(owner);
  });
  syncing.set(owner, work);
  return work;
}
export async function onlineCheckOut(owner: string, eventId: string) {
  // Upload the Bluetooth proof first when the member has only an offline copy.
  await syncCheckIns(owner);
  const reply = await checkinApi<{
    receipt: CheckInReceipt;
    keys: PassPublicKey[];
  }>({
    action: "checkout",
    eventId,
  });
  const verified = verifyReceipt(reply.receipt, reply.keys);
  if (
    verified.pass.sub !== owner ||
    verified.host.event !== eventId ||
    reply.receipt.action !== "check-out"
  )
    throw new Error("Check-out does not match your attendance.");
  await localStore.set(`${owner}/keys`, JSON.stringify(reply.keys));
  await importReceipts(owner, [reply.receipt], reply.keys, undefined, "synced");
  return { receipt: reply.receipt, host: verified.host };
}
async function uploadCheckIns(owner: string) {
  await syncRemovals(owner);
  await syncRemovals(owner, true);
  const pending = [
    ...(await checkIns(owner)),
    ...(await checkOuts(owner)),
  ].filter((record) => record.status === "pending");
  for (let offset = 0; offset < pending.length; offset += 25) {
    const batch = pending.slice(offset, offset + 25);
    const reply = await checkinApi<{
      results: {
        id: string;
        status: "accepted" | "duplicate" | "rejected";
        error?: string;
      }[];
    }>({ action: "sync", receipts: batch.map((record) => record.receipt) });
    await serial(async () => {
      for (const result of reply.results) {
        const record = batch.find((record) => record.receipt.id === result.id);
        if (!record) continue;
        const key = `${owner}/${record.receipt.action === "check-out" ? "checkout" : "checkin"}/${record.eventId}/${record.memberId}`;
        const currentRaw = await localStore.get(key);
        if (!currentRaw) continue;
        const current: StoredCheckIn = JSON.parse(currentRaw);
        if (current.receipt.id !== result.id) continue;
        await localStore.set(
          key,
          JSON.stringify({
            ...current,
            status: result.status === "rejected" ? "rejected" : "synced",
            error: result.error,
          }),
        );
      }
    });
    changed();
  }
}

// QR scans made on an organiser’s phone also reach the member when connected.
export async function refreshOwnAttendance(owner: string) {
  const reply = await checkinApi<{
    receipts: CheckInReceipt[];
    checkouts: CheckInReceipt[];
    keys: PassPublicKey[];
  }>({ action: "attendance" });
  await localStore.set(`${owner}/keys`, JSON.stringify(reply.keys));
  await importReceipts(
    owner,
    [...reply.receipts, ...reply.checkouts],
    reply.keys,
    undefined,
    "synced",
  );
}
