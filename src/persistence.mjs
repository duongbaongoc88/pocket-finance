import { STORAGE, readState, ledgerEpoch } from "./storage.mjs";

export const DATABASE = "pocket-finance-ledger";
export const STORE = "state";
export const FORMAT = "pocket-finance-indexeddb";
const KEY = "ledger";
const unavailable = () => new Error("Site storage is unavailable. Your saved data was not changed. Enable site storage and reload before editing.");
const versions = () => ({ personal: crypto.randomUUID(), demo: crypto.randomUUID() });

function checkedSnapshot(value) {
  if (!value || typeof value.id !== "string" || !value.id ||
      !Number.isSafeInteger(value.revision) || value.revision < 0 ||
      (value.raw !== null && typeof value.raw !== "string") ||
      ["personal", "demo"].some((mode) => typeof value.reviewVersions?.[mode] !== "string" || !value.reviewVersions[mode]))
    throw new Error("The saved ledger record could not be read. Saving is locked; reload or restore a backup.");
  return value;
}

function migrationSource(raw) {
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return raw; }
  if (parsed?.format !== FORMAT || !Object.hasOwn(parsed, "legacyRaw")) return raw;
  if (parsed.legacyRaw !== null && typeof parsed.legacyRaw !== "string")
    throw new Error("The interrupted migration could not be read. The original data has been preserved.");
  return parsed.legacyRaw;
}

function nextVersions(snapshot, raw) {
  const before = readState(snapshot.raw), after = readState(raw);
  return Object.fromEntries(["personal", "demo"].map((mode) => [mode,
    before.recovery || after.recovery ||
    before[mode].currency !== after[mode].currency ||
    ledgerEpoch(before, mode) !== ledgerEpoch(after, mode)
      ? crypto.randomUUID() : snapshot.reviewVersions[mode],
  ]));
}

// One readwrite transaction owns the authoritative read, validation and write.
// localStorage is ONLY a migration source / old-client guard / change signal.
export function createLedgerStorage(environment = globalThis) {
  const listeners = new Set();
  let channel;
  function publish(snapshot) {
    // Notification failure cannot undo or misreport an already committed save.
    try {
      environment.localStorage.setItem(STORAGE, JSON.stringify({
        format: FORMAT, id: snapshot.id, revision: snapshot.revision,
      }));
    } catch {}
    try { channel?.postMessage({ id: snapshot.id, revision: snapshot.revision }); } catch {}
  }
  function open() {
    return new Promise((resolve, reject) => {
      let request, canceled = false;
      try {
        if (!environment.indexedDB) throw unavailable();
        request = environment.indexedDB.open(DATABASE, 1);
      } catch (error) { reject(error); return; }
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onerror = () => reject(request.error || unavailable());
      request.onblocked = () => {
        canceled = true;
        reject(new Error("Close older Pocket Finance tabs and reload to open your saved ledger. Nothing was changed."));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (canceled) { db.close(); return; }
        db.onversionchange = () => db.close();
        resolve(db);
      };
    });
  }
  async function transaction(transform, initialize = false) {
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, result, failure, changed = false;
      try {
        const mode = transform || initialize ? "readwrite" : "readonly";
        try { tx = db.transaction(STORE, mode, { durability: "strict" }); }
        catch (error) {
          if (!(error instanceof TypeError)) throw error;
          tx = db.transaction(STORE, mode);
        }
      } catch (error) { db.close(); reject(error); return; }
      tx.oncomplete = () => {
        db.close();
        if (changed || initialize) publish(result);
        resolve(result);
      };
      tx.onabort = () => {
        db.close();
        reject(failure || tx.error || unavailable());
      };
      const store = tx.objectStore(STORE), request = store.get(KEY);
      request.onerror = () => { failure = request.error; };
      request.onsuccess = () => {
        try {
          let snapshot = request.result;
          if (snapshot === undefined) {
            if (!initialize) throw new Error("Your ledger database is unavailable. Reload before editing; nothing was saved.");
            const raw = migrationSource(environment.localStorage.getItem(STORAGE));
            snapshot = { id: crypto.randomUUID(), revision: 0, raw, reviewVersions: versions() };
            // Old clients reject this unknown format and stop writing. Keep the
            // EXACT legacy bytes in the same atomic localStorage write BEFORE
            // copying: a closed tab/aborted transaction can safely retry from it.
            environment.localStorage.setItem(STORAGE, JSON.stringify({
              format: FORMAT, id: snapshot.id, legacyRaw: raw,
            }));
            changed = true;
          }
          checkedSnapshot(snapshot);
          if (transform) {
            const raw = transform(Object.freeze({ ...snapshot,
              reviewVersions: Object.freeze({ ...snapshot.reviewVersions }),
            }));
            if (raw !== null && typeof raw !== "string")
              throw new TypeError("A ledger transaction must return its serialized state synchronously.");
            if (raw !== snapshot.raw) {
              snapshot = { ...snapshot, raw, revision: snapshot.revision + 1,
                reviewVersions: nextVersions(snapshot, raw) };
              changed = true;
            }
          }
          result = snapshot;
          if (changed) store.put(snapshot, KEY);
        } catch (error) { failure = error; tx.abort(); }
      };
    });
  }
  function withLock(work) {
    // Retain coordination with old clients during the upgrade. Correctness for
    // new clients comes from the IDB transaction, not a cached localStorage read.
    return environment.navigator?.locks
      ? environment.navigator.locks.request(STORAGE, work) : work();
  }
  return {
    initialize: () => withLock(() => transaction(null, true)),
    read: () => transaction(null),
    mutate: (transform) => withLock(() => transaction(transform)),
    subscribe(listener) {
      listeners.add(listener);
      if (!channel && environment.BroadcastChannel) {
        channel = new environment.BroadcastChannel(DATABASE);
        channel.onmessage = (event) => {
          for (const callback of listeners) callback(event.data);
        };
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size) { channel?.close(); channel = undefined; }
      };
    },
    unavailableSnapshot(error) {
      let raw = null;
      try { raw = migrationSource(environment.localStorage.getItem(STORAGE)); } catch {}
      return { id: "unavailable", revision: 0, raw, reviewVersions: versions(),
        error: error?.message || unavailable().message };
    },
  };
}

export const ledgerStorage = createLedgerStorage();
