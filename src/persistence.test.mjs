import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import { createLedgerStorage, FORMAT } from "./persistence.mjs";
import { emptyLedger, categoryList } from "./finance.mjs";
import { STORAGE, readState, mergeState, resetLedgerEpochs, ledgerEpoch } from "./storage.mjs";
import { appendConfirmedImport, removeReviewedTransaction } from "./ledger-actions.mjs";

const row = (id) => ({ id, date: "2026-11-21", type: "expense", amount: 125,
  description: id, category: "Other", note: "" });
const completeLedger = () => ({ ...emptyLedger(), categories: categoryList(emptyLedger()), categoryTypes: {} });
const state = () => resetLedgerEpochs({ mode: "personal",
  personal: { ...completeLedger(), transactions: [row("kept")] }, demo: completeLedger() });
function setup(raw = JSON.stringify(state(), null, 2), indexedDB = new IDBFactory()) {
  const values = new Map(raw === null ? [] : [[STORAGE, raw]]);
  const localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
  const environment = { indexedDB, localStorage };
  return { raw, environment, values, a: createLedgerStorage(environment),
    b: createLedgerStorage(environment), c: createLedgerStorage(environment) };
}

test("migration preserves exact legacy bytes, both ledgers, epochs and history", async () => {
  const f = setup(), migrated = await f.a.initialize();
  assert.equal(migrated.raw, f.raw);
  assert.deepEqual(readState(migrated.raw), readState(f.raw));
  assert.deepEqual(await f.b.initialize(), migrated);
  const signal = JSON.parse(f.values.get(STORAGE));
  assert.equal(signal.format, FORMAT);
  assert.equal(Object.hasOwn(signal, "legacyRaw"), false);
  assert.ok(readState(f.values.get(STORAGE)).recovery, "old clients fail closed on the new format");
});

test("two migrating tabs adopt one complete snapshot without duplicating or replacing data", async () => {
  const f = setup();
  const [a, b] = await Promise.all([f.a.initialize(), f.b.initialize()]);
  assert.deepEqual(a, b);
  assert.equal(a.raw, f.raw);
  assert.equal(a.revision, 0);
});

test("interruption after the migration guard retains exact bytes and another tab resumes", async () => {
  const f = setup(), original = f.environment.localStorage.setItem;
  f.environment.localStorage.setItem = (key, value) => {
    original(key, value);
    if (Object.hasOwn(JSON.parse(value), "legacyRaw")) throw new Error("interrupted");
  };
  await assert.rejects(f.a.initialize(), /interrupted/);
  assert.equal(JSON.parse(f.values.get(STORAGE)).legacyRaw, f.raw);
  await assert.rejects(f.b.read(), /unavailable/);
  f.environment.localStorage.setItem = original;
  const [b, c] = await Promise.all([f.b.initialize(), f.c.initialize()]);
  assert.equal(b.raw, f.raw);
  assert.deepEqual(b, c);
});

test("an aborted staged migration rolls back IDB and remains resumable", async () => {
  const native = new IDBFactory();
  let abort = true;
  const indexedDB = { open(...args) {
    const request = native.open(...args);
    request.addEventListener("success", () => {
      const db = request.result, transact = db.transaction.bind(db);
      db.transaction = (...args) => {
        const tx = transact(...args), objectStore = tx.objectStore.bind(tx);
        tx.objectStore = (...args) => {
          const store = objectStore(...args), put = store.put.bind(store);
          store.put = (...args) => {
            const pending = put(...args);
            if (abort) { abort = false; tx.abort(); }
            return pending;
          };
          return store;
        };
        return tx;
      };
    });
    return request;
  } };
  const f = setup(undefined, indexedDB);
  await assert.rejects(f.a.initialize());
  assert.equal(JSON.parse(f.values.get(STORAGE)).legacyRaw, f.raw);
  await assert.rejects(f.b.read(), /unavailable/);
  assert.equal((await f.b.initialize()).raw, f.raw);
});

test("malformed legacy bytes stay recoverable and never become a writable empty ledger", async () => {
  const f = setup("{broken"), migrated = await f.a.initialize();
  assert.equal(migrated.raw, "{broken");
  assert.equal(readState(migrated.raw).recovery.raw, "{broken");
  await assert.rejects(f.a.mutate((snapshot) => {
    const bad = readState(snapshot.raw);
    return JSON.stringify(mergeState(bad, state(), bad));
  }), /locked/);
  assert.equal((await f.b.read()).raw, "{broken");
});

test("a missing database behind a completed marker is read-only, not an empty ledger", async () => {
  const marker = JSON.stringify({ format: FORMAT, id: "missing", revision: 9 });
  const f = setup(marker), snapshot = await f.a.initialize();
  assert.equal(snapshot.raw, marker);
  assert.ok(readState(snapshot.raw).recovery);
});

test("unavailable IDB does not change or fall back to writing the legacy ledger", async () => {
  const f = setup();
  f.environment.indexedDB = undefined;
  await assert.rejects(f.a.initialize(), /unavailable/);
  assert.equal(f.values.get(STORAGE), f.raw);
});

test("restore followed by a queued currency change and stale import cannot overwrite the currency", async () => {
  const f = setup(), initial = await f.a.initialize();
  await f.a.mutate((snapshot) => {
    const before = readState(snapshot.raw);
    return JSON.stringify(mergeState(before, before, before, { replaceMode: "personal" }));
  });
  const reviewed = await f.a.read(), before = readState(reviewed.raw);
  assert.notEqual(ledgerEpoch(before, "personal"), ledgerEpoch(readState(initial.raw), "personal"));
  // Deliberately return a stale localStorage view. Transactions must not read it.
  f.environment.localStorage.getItem = () => reviewed.raw;
  const changed = f.b.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    latest.personal.currency = "USD";
    return JSON.stringify(latest);
  });
  const imported = f.a.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    latest.personal = appendConfirmedImport(latest.personal, [row("incoming")], "VND", new Set(),
      { reviewed: reviewed.reviewVersions.personal, current: snapshot.reviewVersions.personal });
    return JSON.stringify(latest);
  });
  const [currency, rejected] = await Promise.allSettled([changed, imported]);
  assert.equal(currency.status, "fulfilled");
  assert.equal(rejected.status, "rejected");
  assert.match(rejected.reason.message, /nothing was imported/);
  const saved = readState((await f.a.read()).raw);
  assert.equal(saved.personal.currency, "USD");
  assert.deepEqual(saved.personal.transactions, before.personal.transactions);
  assert.equal(ledgerEpoch(saved, "personal"), ledgerEpoch(before, "personal"));
});

test("durable review versions reject a queued currency round trip, but not unrelated writes", async () => {
  const f = setup(), reviewed = await f.a.initialize();
  const unrelated = await f.b.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    latest.personal.budgets["2026-11"] = { Other: 500 };
    return JSON.stringify(latest);
  });
  assert.deepEqual(unrelated.reviewVersions, reviewed.reviewVersions);
  for (const currency of ["USD", "VND"]) await f.b.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    latest.personal.currency = currency;
    return JSON.stringify(latest);
  });
  const current = await f.a.read();
  assert.equal(readState(current.raw).personal.currency, "VND");
  assert.notEqual(current.reviewVersions.personal, reviewed.reviewVersions.personal);
  assert.equal(current.reviewVersions.demo, reviewed.reviewVersions.demo);
  await assert.rejects(f.a.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    latest.personal = appendConfirmedImport(latest.personal, [row("incoming")], "VND", new Set(),
      { reviewed: reviewed.reviewVersions.personal, current: snapshot.reviewVersions.personal });
    return JSON.stringify(latest);
  }), /nothing was imported/);
  assert.equal((await f.a.read()).raw, current.raw);
});

test("pre-change single-ledger backups restore through the same atomic path", async () => {
  const f = setup(), before = await f.a.initialize();
  const oldBackup = { ...emptyLedger(), currency: "USD", transactions: [row("old-backup")] };
  const saved = await f.b.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    return JSON.stringify(mergeState(latest, { ...latest, personal: oldBackup }, latest, { replaceMode: "personal" }));
  });
  const after = readState(saved.raw);
  assert.deepEqual(after.personal, oldBackup);
  assert.deepEqual(after.demo, readState(before.raw).demo);
  assert.notEqual(ledgerEpoch(after, "personal"), ledgerEpoch(readState(before.raw), "personal"));
  assert.notEqual(saved.reviewVersions.personal, before.reviewVersions.personal);
});

test("a rejected mutation rolls back without publishing or altering either ledger", async () => {
  const f = setup(), before = await f.a.initialize(), signal = f.values.get(STORAGE);
  await assert.rejects(f.b.mutate(() => { throw new Error("conflict"); }), /conflict/);
  assert.deepEqual(await f.a.read(), before);
  assert.equal(f.values.get(STORAGE), signal);
});

test("Delete queued after restore rejects the missing row against canonical data without a write", async () => {
  const f = setup(), before = await f.a.initialize(), reviewed = readState(before.raw).personal.transactions[0];
  const restore = f.b.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    return JSON.stringify(mergeState(latest,
      { ...latest, personal: { ...latest.personal, transactions: [row("restored")] } },
      latest, { replaceMode: "personal" }));
  });
  const deletion = f.a.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    latest.personal = removeReviewedTransaction(latest.personal, reviewed);
    return JSON.stringify(latest);
  });
  const rejection = assert.rejects(deletion, /no longer exists.*Nothing was deleted/);
  const restored = await restore;
  await rejection;
  assert.deepEqual(await f.a.read(), restored);
  assert.equal(JSON.parse(f.values.get(STORAGE)).revision, restored.revision);
});

test("notification failure after commit never loses or misreports the saved transaction", async () => {
  const f = setup();
  await f.a.initialize();
  f.environment.localStorage.setItem = () => { throw new Error("notification unavailable"); };
  const saved = await f.b.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    latest.personal.transactions.push(row("committed"));
    return JSON.stringify(latest);
  });
  assert.deepEqual(await f.a.read(), saved);
  assert.equal(readState(saved.raw).personal.transactions.length, 2);
});
