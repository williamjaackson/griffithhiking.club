import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { EventEmitter } from "node:events";
import { randomBytes, randomUUID } from "node:crypto";
import { ed25519 } from "../node_modules/@noble/curves/ed25519.js";
import { signPass, encodeBase64Url } from "../src/domain/pass-credential.ts";
import {
  signHostPermit,
  signReceipt,
  signOnlineCheckout,
} from "../src/domain/checkin-credential.ts";
import { stillOut } from "../src/domain/checkin.ts";
const root = resolve(import.meta.dirname, "..");
const devices = new Map();
globalThis.ghcAdapters = {};
function radio(id) {
  const events = new EventEmitter();
  const device = {
    id,
    events,
    advertising: false,
    connections: new Set(),
    subscriptions: new Set(),
  };
  devices.set(id, device);
  const on = (name, listener) => {
    events.on(name, listener);
    return () => events.off(name, listener);
  };
  return {
    addEventListener: on,
    addDeviceFoundListener: (listener) => on("found", listener),
    requestBluetoothPermission: async () => true,
    isBluetoothEnabled: async () => true,
    setServices() {},
    startAdvertising() {
      device.advertising = true;
      queueMicrotask(() => events.emit("advertisingStarted", {}));
    },
    stopAdvertising() {
      device.advertising = false;
    },
    startScan() {
      for (const peer of devices.values())
        if (peer.id !== id && peer.advertising)
          queueMicrotask(() =>
            events.emit("found", { id: peer.id, rssi: -40 }),
          );
    },
    stopScan() {},
    async connect(peer) {
      device.connections.add(peer);
    },
    disconnect(peer) {
      device.connections.delete(peer);
      devices
        .get(peer)
        ?.events.emit("peripheralUnsubscribed", { centralId: id });
    },
    async discoverServices() {},
    async requestMTU() {
      return 185;
    },
    async getMaximumWriteLength() {
      return 20;
    },
    async subscribeToCharacteristic(peer) {
      device.subscriptions.add(peer);
    },
    async writeCharacteristic(peer, serviceUUID, characteristicUUID, value) {
      assert.ok(device.connections.has(peer));
      devices.get(peer).events.emit("peripheralWriteRequest", {
        centralId: id,
        serviceUUID,
        characteristicUUID,
        value,
      });
    },
    async updateCharacteristicValue(serviceUUID, characteristicUUID, value) {
      if (device.dropNextNotification) {
        device.dropNextNotification = false;
        return;
      }
      for (const peer of devices.values())
        if (peer.connections.has(id) && peer.subscriptions.has(id))
          peer.events.emit("characteristicValueChanged", {
            deviceId: id,
            serviceUUID,
            characteristicUUID,
            value,
          });
    },
  };
}
async function phone(folder, id) {
  const db = new DatabaseSync(join(folder, id + ".sqlite"));
  const ble = radio(id);
  const secrets = join(folder, id + ".json");
  const secureCache = {
    async getItem(key) {
      try {
        return JSON.parse(await readFile(secrets, "utf8"))[key] ?? null;
      } catch {
        return null;
      }
    },
    async setItem(key, value) {
      let old = {};
      try {
        old = JSON.parse(await readFile(secrets, "utf8"));
      } catch {}
      await writeFile(secrets, JSON.stringify({ ...old, [key]: value }));
    },
    async removeItem() {},
  };
  const state = { online: false, db, secureCache, ble };
  const sqlite = {
    async openDatabaseAsync() {
      return {
        async execAsync(sql) {
          db.exec(sql);
        },
        async runAsync(sql, ...args) {
          return db.prepare(sql).run(...args);
        },
        async getFirstAsync(sql, ...args) {
          return db.prepare(sql).get(...args);
        },
        async getAllAsync(sql, ...args) {
          return db.prepare(sql).all(...args);
        },
      };
    },
  };
  state.sqlite = sqlite;
  state.crypto = {
    getRandomBytes: (n) => new Uint8Array(randomBytes(n)),
    randomUUID,
  };
  state.api = async (body) => {
    if (!state.online) throw new Error("Offline");
    if (body.action === "attendance") {
      return (
        state.attendance ?? {
          receipts: [],
          checkouts: [],
          keys: JSON.parse(
            db
              .prepare(
                "SELECT value FROM local_records WHERE key LIKE '%/keys' LIMIT 1",
              )
              .get()?.value ?? "[]",
          ),
        }
      );
    }
    if (body.action === "checkout") {
      assert.ok(state.checkoutReply);
      assert.ok(
        state.syncedReceipts?.length,
        "pending Bluetooth proof uploads before online checkout",
      );
      return state.checkoutReply;
    }
    if (body.action === "prepare") {
      state.prepareCalls = (state.prepareCalls ?? 0) + 1;
      assert.ok(state.preparation);
      return state.preparation;
    }
    if (body.action === "removals" || body.action === "checkout-removals") {
      const field =
        body.action === "checkout-removals"
          ? "serverCheckoutRemovals"
          : "serverRemovals";
      state[field] ??= [];
      if (!state.rejectRemovals) {
        for (const removal of body.removals) {
          const old = state[field].find(
            (r) =>
              r.eventId === removal.eventId && r.memberId === removal.memberId,
          );
          if (!old || old.at < removal.at) {
            state[field] = state[field].filter((r) => r !== old);
            const { status, ...remote } = removal;
            state[field].push(remote);
          }
        }
      }
      return {
        results: body.removals.map((r) => ({
          id: r.id,
          status: state.rejectRemovals ? "rejected" : "accepted",
          error: state.rejectRemovals ? "Check-in access required." : undefined,
        })),
        removals: state[field],
      };
    }
    assert.equal(body.action, "sync");
    await state.beforeSync?.(body.receipts);
    state.syncedReceipts ??= [];
    state.syncedReceipts.push(...body.receipts);
    return {
      results: body.receipts.map((r) => ({ id: r.id, status: "accepted" })),
    };
  };
  globalThis.ghcAdapters[id] = state;
  const modules = {
    "expo-network": `export const getNetworkStateAsync=async()=>({isConnected:globalThis.ghcAdapters[${JSON.stringify(id)}].online});`,
    "react-native": 'export const Platform={OS:"ios"};',
    "expo-crypto": `export const {getRandomBytes,randomUUID}=globalThis.ghcAdapters[${JSON.stringify(id)}].crypto;`,
    "expo-sqlite": `export const {openDatabaseAsync}=globalThis.ghcAdapters[${JSON.stringify(id)}].sqlite;`,
    "munim-bluetooth": `export const {${Object.keys(ble).join(",")}}=globalThis.ghcAdapters[${JSON.stringify(id)}].ble;`,
    "./secure-cache": `export const secureCache=globalThis.ghcAdapters[${JSON.stringify(id)}].secureCache;`,
    "./checkin-api": `export const checkinApi=globalThis.ghcAdapters[${JSON.stringify(id)}].api;`,
  };
  const file = join(folder, id + "-" + randomUUID() + ".mjs");
  await build({
    stdin: {
      contents:
        'export * from "./src/data/checkin-store"; export * from "./src/data/nearby"; export * from "./src/data/member-checkout"; export {localStore} from "./src/data/local-store"; export * from "./src/data/event-cache";',
      resolveDir: root,
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: file,
    logLevel: "silent",
    plugins: [
      {
        name: "native-adapters",
        setup(b) {
          b.onResolve({ filter: /.*/ }, (args) =>
            Object.hasOwn(modules, args.path)
              ? { path: args.path, namespace: "mock" }
              : undefined,
          );
          b.onLoad({ filter: /.*/, namespace: "mock" }, (args) => ({
            contents: modules[args.path],
            loader: "js",
          }));
        },
      },
    ],
  });
  return { ...(await import(file)), state, close: () => db.close() };
}
test(
  "offline QR and member Bluetooth survive restart and deduplicate",
  { timeout: 60000 },
  async () => {
    const folder = await mkdtemp(join(tmpdir(), "ghc-checkin-"));
    const phones = [];
    let stop;
    try {
      const a = await phone(folder, "organiser-a"),
        b = await phone(folder, "organiser-b"),
        m = await phone(folder, "member");
      phones.push(a, b, m);
      const organiser = randomUUID(),
        member = randomUUID(),
        other = randomUUID(),
        event = randomUUID(),
        now = Math.floor(Date.now() / 1000),
        rootKey = randomBytes(32);
      const keys = [
        { id: "test", key: encodeBase64Url(ed25519.getPublicKey(rootKey)) },
      ];
      const pass = (sub) => ({
        barcode: signPass(
          {
            sub,
            jti: randomUUID(),
            iat: now - 60,
            exp: now + 86400,
            av: "a".repeat(64),
            role: "priority",
          },
          "test",
          rootKey,
        ),
        keys,
        expiresAt: now + 86400,
      });
      const memberPass = pass(member),
        otherPass = pass(other);
      const prep = async (p) => {
        const device = await p.scannerKey(organiser);
        const id = randomUUID();
        const claims = {
          sub: organiser,
          event,
          device: device.publicKey,
          jti: id,
          iat: now - 60,
          exp: now + 86400,
          title: "Test hike",
          start: "2026-11-17",
          kind: "hike",
          distanceKm: 8.5,
        };
        const snapshot = {
          id,
          permit: signHostPermit(claims, "test", rootKey),
          preparedAt: claims.iat,
          expiresAt: claims.exp,
          event: {
            id: event,
            title: claims.title,
            start: claims.start,
            kind: claims.kind,
            distanceKm: 8.5,
          },
          keys,
          revokedPasses: [],
          members: [
            { id: member, name: "Member", number: "GHC-A" },
            { id: other, name: "Other", number: "GHC-B" },
          ],
          receipts: [],
        };
        await p.localStore.set(
          `${organiser}/hike/${event}`,
          JSON.stringify(snapshot),
        );
        return snapshot;
      };
      const [key1, key2] = await Promise.all([
        a.scannerKey(organiser),
        a.scannerKey(organiser),
      ]);
      assert.equal(
        key1.publicKey,
        key2.publicKey,
        "concurrent setup preserves one identity",
      );
      const pa = await prep(a),
        pb = await prep(b);
      const bKey = (await b.scannerKey(organiser)).publicKey;
      b.state.online = true;
      b.state.preparation = { ...pb, preparedAt: now };
      await b.localStore.set(
        `${organiser}/hike/${event}`,
        JSON.stringify({ ...pb, preparedAt: now - 120 }),
      );
      await Promise.all([
        b.ensureHikePrepared(organiser, event),
        b.ensureHikePrepared(organiser, event),
      ]);
      await b.ensureHikePrepared(organiser, event);
      assert.equal(
        b.state.prepareCalls,
        1,
        "automatic preparation coalesces requests and reuses fresh data",
      );
      b.state.online = false;
      await b.cacheEvents(organiser, [
        {
          id: event,
          title: "Test hike",
          detailsUnlocked: true,
          meetingPoint: "Private location",
          timeLabel: "7 am",
        },
      ]);

      const organiserPass = pass(organiser);
      await a.state.secureCache.setItem(
        `ghc.pass.${organiser}`,
        JSON.stringify(organiserPass),
      );
      const [self1, self2] = await Promise.all([
        a.recordOwnCheckIn(organiser, pa),
        a.recordOwnCheckIn(organiser, pa),
      ]);
      assert.equal(
        self1.id,
        self2.id,
        "opening check-in concurrently counts the organiser once without an RSVP",
      );
      assert.equal(
        (await a.recordOwnCheckIn(organiser, pa)).id,
        self1.id,
        "reopening preserves an existing self check-in",
      );
      assert.equal(
        (await a.checkIns(organiser)).filter(
          (record) => record.memberId === organiser,
        ).length,
        1,
      );
      const [r1, r2] = await Promise.all([
        a.recordPass(organiser, pa, memberPass.barcode, "qr"),
        a.recordPass(organiser, pa, memberPass.barcode, "qr"),
      ]);
      assert.equal(r1.id, r2.id);
      await assert.rejects(
        a.recordPass(organiser, pa, pass(randomUUID()).barcode, "qr"),
        /not confirmed/,
      );
      await assert.rejects(
        a.recordPass(organiser, pa, memberPass.barcode + "x", "qr"),
      );
      let currentSnapshot = pa;
      stop = await a.startNearbyHost(
        organiser,
        pa,
        undefined,
        () => currentSnapshot,
      );
      devices.get("organiser-a").dropNextNotification = true;
      const receipt = await m.nearbyCheckIn(member, memberPass);
      assert.equal(
        receipt.receipt.id,
        r1.id,
        "Bluetooth retry returns durable original receipt",
      );
      assert.equal((await m.checkIns(member)).length, 1);
      assert.equal((await m.checkIns(member))[0].avatarRole, "priority");
      assert.equal(
        (await m.checkIns(member))[0].avatarSeed,
        "a".repeat(64),
        "nearby check-in carries the verified avatar hash",
      );
      const lateMember = randomUUID();
      currentSnapshot = {
        ...pa,
        members: [
          ...pa.members,
          { id: lateMember, name: "Late registrant", number: "GHC-L" },
        ],
      };
      await m.nearbyCheckIn(lateMember, pass(lateMember));
      assert.ok(
        (await a.checkIns(organiser)).some(
          (record) => record.memberId === lateMember,
        ),
        "an open host uses the automatically refreshed roster",
      );

      stop();
      stop = await a.startNearbyHost(
        organiser,
        pa,
        undefined,
        () => currentSnapshot,
        () => "check-out",
      );
      const checkedOut = await m.nearbyCheckIn(member, memberPass, {
        mode: "check-out",
        eventId: event,
      });
      assert.equal(checkedOut.receipt.action, "check-out");
      assert.equal(
        (await m.checkOuts(member)).length,
        1,
        "member stores signed nearby check-out offline",
      );
      assert.equal(
        stillOut(await m.checkIns(member), await m.checkOuts(member)).length,
        0,
        "successful nearby check-in becomes checkout and then complete",
      );
      assert.equal(
        (await a.recordCheckOut(organiser, pa, memberPass.barcode, "qr")).id,
        checkedOut.receipt.id,
        "QR and Bluetooth checkout deduplicate",
      );
      await assert.rejects(
        a.recordPass(organiser, pa, memberPass.barcode, "qr"),
        /already checked out/,
      );
      await assert.rejects(
        m.nearbyCheckIn(member, memberPass),
        /not accepting/,
      );
      await assert.rejects(
        m.nearbyCheckIn(member, memberPass, {
          mode: "check-out",
          eventId: randomUUID(),
        }),
        /different event/,
      );
      const c = await phone(folder, "checkout-scanner");
      phones.push(c);
      const pc = await prep(c);
      await c.recordCheckOut(organiser, pc, memberPass.barcode, "qr");
      assert.equal(
        (await c.checkIns(organiser)).length,
        0,
        "checkout never manufactures attendance",
      );
      await assert.rejects(
        c.recordPass(organiser, pc, memberPass.barcode, "qr"),
        /already checked out/,
        "check-in cannot silently reopen a known return",
      );
      await c.importReceipts(organiser, [r1], keys, event, "synced");
      assert.equal(
        stillOut(await c.checkIns(organiser), await c.checkOuts(organiser))
          .length,
        0,
        "out-of-order arrival preserves returned status",
      );
      assert.equal(
        (await c.checkIns(organiser)).length,
        1,
        "checkout retains hike credit",
      );
      const qrMember = await phone(folder, "qr-member");
      phones.push(qrMember);
      qrMember.state.online = true;
      qrMember.state.attendance = {
        receipts: [r1],
        checkouts: [checkedOut.receipt],
        keys,
      };
      await qrMember.syncCheckIns(member);
      assert.equal(
        (await qrMember.checkIns(member)).length,
        1,
        "QR attendance reaches member after reconnect",
      );
      assert.equal(
        stillOut(
          await qrMember.checkIns(member),
          await qrMember.checkOuts(member),
        ).length,
        0,
        "QR checkout updates member button state after reconnect",
      );
      c.close();
      phones.splice(phones.indexOf(c), 1);
      const c2 = await phone(folder, "checkout-scanner");
      phones.push(c2);
      assert.equal(
        (await c2.checkOuts(organiser))[0].avatarRole,
        "priority",
        "checkout and appearance survive restart",
      );
      c2.state.online = true;
      await c2.syncCheckIns(organiser);
      assert.equal((await c2.checkOuts(organiser))[0].status, "synced");
      await c2.removeCheckIn(organiser, pc, (await c2.checkIns(organiser))[0]);
      assert.equal(
        (await c2.checkOuts(organiser)).length,
        0,
        "deleting attendance clears the matching checkout locally",
      );
      await c2.recordPass(organiser, pc, memberPass.barcode, "qr");
      assert.equal(
        stillOut(await c2.checkIns(organiser), await c2.checkOuts(organiser))
          .length,
        1,
        "fresh check-in after deletion is outstanding",
      );
      await b.recordPass(organiser, pb, otherPass.barcode, "qr");
      await b.recordPass(organiser, pb, memberPass.barcode, "qr");
      assert.equal((await a.checkIns(organiser)).length, 3);
      assert.equal((await b.checkIns(organiser)).length, 2);
      assert.equal(
        typeof b.syncNearbyScanners,
        "undefined",
        "scanner-to-scanner sync is not exposed",
      );
      await assert.rejects(b.syncCheckIns(organiser), /Offline/);
      assert.ok(
        (await b.checkIns(organiser)).every((r) => r.status === "pending"),
      );
      stop();
      stop = null;
      b.close();
      phones.splice(phones.indexOf(b), 1);
      const restarted = await phone(folder, "organiser-b");
      phones.push(restarted);
      assert.equal(
        (await restarted.checkIns(organiser)).length,
        2,
        "queue survives process restart",
      );
      assert.equal(
        (await restarted.preparedHike(organiser, event)).permit,
        pb.permit,
      );
      assert.equal((await restarted.scannerKey(organiser)).publicKey, bKey);
      assert.ok(
        (await restarted.checkIns(organiser)).every(
          (record) =>
            record.avatarSeed === "a".repeat(64) &&
            record.avatarRole === "priority",
        ),
        "scanned avatar hashes survive offline restart",
      );
      const cachedEvent = (await restarted.cachedEvents(organiser, event))[0];
      assert.equal(
        cachedEvent.title,
        "Test hike",
        "the hike remains navigable after an offline restart",
      );
      assert.equal(cachedEvent.meetingPoint, "");
      assert.equal(cachedEvent.timeLabel, "");
      assert.equal(cachedEvent.detailsUnlocked, false);
      assert.deepEqual(
        await restarted.cachedEvents(randomUUID()),
        [],
        "hike caches stay account-scoped",
      );

      assert.equal(
        (await restarted.checkIns(randomUUID())).length,
        0,
        "accounts cannot read each other’s queue",
      );
      restarted.state.online = true;
      await restarted.syncCheckIns(organiser);
      assert.ok(
        (await restarted.checkIns(organiser)).every(
          (r) => r.status === "synced",
        ),
      );
      // Deletion is durable offline, and stale receipts cannot resurrect it.
      const victim = (await restarted.checkIns(organiser)).find(
        (r) => r.memberId === member,
      );
      restarted.state.online = false;
      await restarted.removeCheckIn(organiser, pb, victim);
      assert.equal((await restarted.checkIns(organiser)).length, 1);
      await assert.rejects(restarted.syncCheckIns(organiser), /Offline/);
      restarted.close();
      phones.splice(phones.indexOf(restarted), 1);
      const afterDelete = await phone(folder, "organiser-b");
      phones.push(afterDelete);
      assert.equal(
        (await afterDelete.checkIns(organiser)).length,
        1,
        "deletion survives restart",
      );
      assert.equal(
        (await afterDelete.checkInRemovals(organiser))[0].status,
        "pending",
      );
      await afterDelete.importReceipts(
        organiser,
        [victim.receipt],
        keys,
        event,
        "synced",
      );
      assert.equal(
        (await afterDelete.checkIns(organiser)).length,
        1,
        "old roster receipt cannot undo deletion",
      );
      afterDelete.state.online = true;
      await afterDelete.syncCheckIns(organiser);
      assert.equal(
        (await afterDelete.checkInRemovals(organiser))[0].status,
        "synced",
      );
      m.state.online = true;
      m.state.serverRemovals = afterDelete.state.serverRemovals;
      await m.syncCheckIns(member);
      assert.equal(
        (await m.checkIns(member)).length,
        0,
        "member receipt disappears after remote deletion",
      );
      const rescanned = await afterDelete.recordPass(
        organiser,
        pb,
        memberPass.barcode,
        "qr",
      );
      assert.ok(
        rescanned.at > victim.receipt.at,
        "intentional rescan is newer than deletion",
      );
      await afterDelete.syncCheckIns(organiser);
      assert.equal(
        (await afterDelete.checkIns(organiser)).length,
        2,
        "new rescan remains visible after sync",
      );
      const otherRecord = (await afterDelete.checkIns(organiser)).find(
        (r) => r.memberId === other,
      );
      await afterDelete.removeCheckIn(organiser, pb, otherRecord);
      afterDelete.state.rejectRemovals = true;
      await afterDelete.syncCheckIns(organiser);
      assert.equal(
        (await afterDelete.checkIns(organiser)).length,
        2,
        "rejected removal restores attendance",
      );
      assert.equal(
        (await afterDelete.checkInRemovals(organiser)).find(
          (r) => r.memberId === other,
        ).error,
        "Check-in access required.",
      );
      const own = (await a.checkIns(organiser)).find(
        (r) => r.memberId === organiser,
      );
      assert.ok(own);
      await a.removeCheckIn(organiser, pa, own);
      assert.ok(
        !(await a.checkIns(organiser)).some((r) => r.memberId === organiser),
        "deleting yourself removes attendance immediately",
      );
      const reopened = await a.recordOwnCheckIn(organiser, pa);
      assert.notEqual(
        reopened.id,
        own.receipt.id,
        "reopening creates a fresh self check-in after deletion",
      );
      assert.ok(
        reopened.at > own.receipt.at,
        "new self check-in clears the previous deletion cutoff",
      );
      assert.equal(
        (await a.recordOwnCheckIn(organiser, pa)).id,
        reopened.id,
        "further opens do not duplicate attendance",
      );
      // Loss of durable storage must never produce a member success confirmation.
      const original = a.localStore.set;
      a.localStore.set = async () => {
        throw new Error("Storage unavailable");
      };
      const third = randomUUID();
      pa.members.push({ id: third, name: "Third", number: "GHC-C" });
      stop = await a.startNearbyHost(organiser, pa);
      await assert.rejects(
        m.nearbyCheckIn(third, pass(third)),
        /Storage unavailable/,
      );
      stop();
      stop = await a.startNearbyHost(
        organiser,
        pa,
        undefined,
        () => pa,
        () => "check-out",
      );
      await assert.rejects(
        m.memberCheckOut(third, pass(third), event),
        /Check-out wasn’t confirmed/,
        "checkout never confirms before durable storage",
      );
      a.localStore.set = original;
    } finally {
      stop?.();
      for (const p of phones) p.close();
      devices.clear();
      await rm(folder, { recursive: true, force: true });
    }
  },
);

test("concurrent refresh waits for an already-running check-in upload", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ghc-refresh-"));
  const p = await phone(folder, "refresh-scanner");
  const owner = randomUUID();
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  p.state.online = true;
  const original = p.localStore.list;
  p.localStore.list = async (...args) => {
    await pending;
    return original(...args);
  };
  const first = p.syncCheckIns(owner);
  try {
    let secondFinished = false;
    const second = p.syncCheckIns(owner).then(() => {
      secondFinished = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(
      secondFinished,
      false,
      "page refresh must wait for background sync before fetching rankings",
    );
    release();
    await Promise.all([first, second]);
  } finally {
    release();
    p.localStore.list = original;
    await first;
    p.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("online checkout syncs Bluetooth proof, persists the signed return, and drains scans added during upload", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ghc-online-return-"));
  const p = await phone(folder, "online-member");
  const owner = randomUUID(),
    organiser = randomUUID(),
    event = randomUUID();
  const now = Math.floor(Date.now() / 1000),
    issuer = randomBytes(32),
    device = randomBytes(32);
  const keys = [
    { id: "test", key: encodeBase64Url(ed25519.getPublicKey(issuer)) },
  ];
  const permit = signHostPermit(
    {
      sub: organiser,
      event,
      jti: randomUUID(),
      iat: now - 60,
      exp: now + 86400,
      device: encodeBase64Url(ed25519.getPublicKey(device)),
      title: "AGM",
      start: "2026-11-17",
      kind: "meeting",
      distanceKm: null,
    },
    "test",
    issuer,
  );
  const pass = signPass(
    { sub: owner, jti: randomUUID(), iat: now - 60, exp: now + 86400 },
    "test",
    issuer,
  );
  const receipt = signReceipt(
    { id: randomUUID(), at: now, method: "bluetooth", permit, pass },
    device,
  );
  const checkout = signOnlineCheckout(
    {
      id: randomUUID(),
      at: now + 1,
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
  try {
    await p.localStore.set(`${owner}/keys`, JSON.stringify(keys));
    await p.importReceipts(owner, [receipt], keys);
    await assert.rejects(
      p.memberCheckOut(
        owner,
        { barcode: pass, keys, expiresAt: now + 86400 },
        event,
      ),
      /Check-out wasn’t confirmed/,
    );
    assert.equal(
      (await p.checkOuts(owner)).length,
      0,
      "offline with no organiser never queues or confirms a checkout",
    );
    assert.equal(
      stillOut(await p.checkIns(owner), await p.checkOuts(owner)).length,
      1,
    );
    p.state.online = true;
    p.state.checkoutReply = { receipt: checkout, keys };
    await p.memberCheckOut(owner, { barcode: pass, keys }, event);
    assert.equal((await p.checkOuts(owner))[0].status, "synced");
    assert.equal(
      stillOut(await p.checkIns(owner), await p.checkOuts(owner)).length,
      0,
    );
    assert.equal(
      (await p.checkIns(owner)).length,
      1,
      "return retains attendance credit",
    );
    await p.importReceipts(owner, [checkout], keys);
    assert.equal(
      (await p.checkOuts(owner))[0].status,
      "synced",
      "relaying an issuer-signed return does not requeue it as an offline scanner receipt",
    );
    const secondEvent = randomUUID();
    const secondPermit = signHostPermit(
      {
        sub: organiser,
        event: secondEvent,
        jti: randomUUID(),
        iat: now - 60,
        exp: now + 86400,
        device: encodeBase64Url(ed25519.getPublicKey(device)),
        title: "Trip",
        start: "2026-11-17",
        kind: "trip",
        distanceKm: null,
      },
      "test",
      issuer,
    );
    const firstScan = signReceipt(
      { ...receipt, id: randomUUID(), permit: secondPermit },
      device,
    );
    await p.importReceipts(owner, [firstScan], keys);
    let release, started;
    const gate = new Promise((r) => (release = r)),
      entered = new Promise((r) => (started = r));
    p.state.beforeSync = async () => {
      started();
      await gate;
    };
    const running = p.syncCheckIns(owner);
    await entered;
    const offlineReturn = signReceipt(
      { ...firstScan, id: randomUUID(), at: now + 2, action: "check-out" },
      device,
    );
    await p.importReceipts(owner, [offlineReturn], keys);
    const followup = p.syncCheckIns(owner);
    release();
    await Promise.all([running, followup]);
    assert.equal(
      (await p.checkOuts(owner, secondEvent))[0].status,
      "synced",
      "a return recorded mid-upload is drained before sync resolves",
    );
    const reopened = await phone(folder, "online-member");
    assert.equal(
      stillOut(await reopened.checkIns(owner), await reopened.checkOuts(owner))
        .length,
      0,
    );
    reopened.close();
  } finally {
    p.close();
    devices.clear();
    await rm(folder, { recursive: true, force: true });
  }
});

test("undo checkout survives restart and reconciles without restoring stale returns or losing attendance", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ghc-undo-return-"));
  const p = await phone(folder, "undo-scanner");
  const m = await phone(folder, "undo-member");
  let reopened;
  const owner = randomUUID(),
    member = randomUUID(),
    event = randomUUID();
  const now = Math.floor(Date.now() / 1000),
    issuer = randomBytes(32);
  const keys = [
    { id: "test", key: encodeBase64Url(ed25519.getPublicKey(issuer)) },
  ];
  const device = await p.scannerKey(owner);
  const permit = signHostPermit(
    {
      sub: owner,
      event,
      jti: randomUUID(),
      iat: now - 60,
      exp: now + 86400,
      device: device.publicKey,
      title: "Camp",
      start: "2026-11-17",
      kind: "hike",
      distanceKm: null,
    },
    "test",
    issuer,
  );
  const pass = signPass(
    { sub: member, jti: randomUUID(), iat: now - 60, exp: now + 86400 },
    "test",
    issuer,
  );
  const snapshot = {
    id: randomUUID(),
    permit,
    preparedAt: now,
    expiresAt: now + 86400,
    event: {
      id: event,
      title: "Camp",
      start: "2026-11-17",
      kind: "hike",
      distanceKm: null,
    },
    keys,
    revokedPasses: [],
    members: [{ id: member, name: "Member", number: "GHC-A" }],
    receipts: [],
  };
  try {
    await p.localStore.set(`${owner}/keys`, JSON.stringify(keys));
    await m.localStore.set(`${member}/keys`, JSON.stringify(keys));
    await p.recordPass(owner, snapshot, pass, "qr");
    const entry = (await p.checkIns(owner))[0].receipt;
    m.state.online = true;
    m.state.attendance = { receipts: [entry], checkouts: [], keys };
    let notified = false;
    const unsubscribe = m.subscribeCheckIns(() => {
      notified = true;
    });
    await m.refreshOwnAttendance(member);
    unsubscribe();
    assert.equal(notified, true, "QR scan import notifies the open Trail Pass");
    assert.equal(
      stillOut(await m.checkIns(member), await m.checkOuts(member)).length,
      1,
      "remote QR attendance enables Check-out without local scanning",
    );
    assert.equal((await m.checkIns(member))[0].status, "synced");
    m.state.online = false;
    await assert.rejects(m.refreshOwnAttendance(member), /Offline/);
    assert.equal(
      (await m.checkIns(member)).length,
      1,
      "signal loss preserves verified attendance",
    );
    const out = await p.recordCheckOut(owner, snapshot, pass, "manual");
    await m.importReceipts(member, [entry, out], keys);
    await p.removeCheckOut(owner, snapshot, (await p.checkOuts(owner))[0]);
    assert.equal((await p.checkIns(owner)).length, 1);
    assert.equal((await p.checkOuts(owner)).length, 0);
    await assert.rejects(p.syncCheckIns(owner), /Offline/);
    reopened = await phone(folder, "undo-scanner");
    assert.equal(
      (await reopened.checkOuts(owner)).length,
      0,
      "undo persists before any network acknowledgement",
    );
    await reopened.importReceipts(owner, [out], keys, event);
    assert.equal(
      (await reopened.checkOuts(owner)).length,
      0,
      "stale offline copy does not undo deletion",
    );
    reopened.state.online = true;
    await reopened.syncCheckIns(owner);
    assert.equal((await reopened.checkOutRemovals(owner))[0].status, "synced");
    m.state.serverCheckoutRemovals = reopened.state.serverCheckoutRemovals;
    m.state.online = true;
    await m.syncCheckIns(member);
    assert.equal(
      stillOut(await m.checkIns(member), await m.checkOuts(member)).length,
      1,
      "remote undo restores the member's check-out action",
    );
    const fresh = await reopened.recordCheckOut(
      owner,
      snapshot,
      pass,
      "manual",
    );
    assert.ok(
      fresh.at > out.at,
      "deliberate new return clears undo timestamp even in same second",
    );
    await reopened.removeCheckOut(
      owner,
      snapshot,
      (await reopened.checkOuts(owner))[0],
    );
    await reopened.removeCheckOut(owner, snapshot, {
      receipt: out,
      eventId: event,
      memberId: member,
      status: "synced",
    });
    assert.equal(
      (await reopened.checkOutRemovals(owner))[0].at,
      fresh.at,
      "late action cannot lower local cutoff",
    );
    reopened.state.rejectRemovals = true;
    await reopened.syncCheckIns(owner);
    assert.equal(
      (await reopened.checkOutRemovals(owner))[0].at,
      out.at,
      "restore the last accepted cutoff after rejection",
    );
    assert.match(
      (await reopened.checkOutRemovals(owner))[0].error,
      /access required/,
    );
    assert.equal(
      (await reopened.checkOuts(owner))[0].receipt.id,
      fresh.id,
      "server denial restores confirmed return",
    );
    assert.equal(
      (await reopened.checkIns(owner)).length,
      1,
      "all management preserves attendance credit",
    );
  } finally {
    reopened?.close();
    p.close();
    m.close();
    devices.clear();
    await rm(folder, { recursive: true, force: true });
  }
});
