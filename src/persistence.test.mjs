import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import { createLedgerStorage, FORMAT } from "./persistence.mjs";
import { emptyLedger, categoryList } from "./finance.mjs";
import { STORAGE, readState, mergeState, resetLedgerEpochs, ledgerEpoch, assertLedgerEpoch } from "./storage.mjs";
import { appendConfirmedImport, removeReviewedTransaction, appendNewTransaction, replaceReviewedTransaction, assertTransactionCurrency, assertNewTransactionReview, restoreDeletedTransaction } from "./ledger-actions.mjs";
import { assertCategoryReview, changeCategory } from "./categories.mjs";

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

test("category delete queued behind an identical or changed restore refuses the old review without a storage signal", async () => {
  for (const identical of [true, false]) {
    const initial = state();
    initial.personal.transactions[0].category = "Food & drinks";
    const f = setup(JSON.stringify(initial));
    const opened = readState((await f.a.initialize()).raw), mode = "personal";
    const proposed = changeCategory(opened[mode], "Food & drinks", "Shopping", { remove: true });
    const restoring = f.b.mutate((snapshot) => {
      const latest = readState(snapshot.raw), replacement = identical ? latest[mode] : {
        ...latest[mode], transactions: [{ ...row("restored food"), amount: 125000, category: "Food & drinks" }],
      };
      return JSON.stringify(mergeState(latest, { ...latest, [mode]: replacement }, latest, { replaceMode: mode }));
    });
    const deleting = f.a.mutate((snapshot) => {
      const latest = readState(snapshot.raw);
      assertCategoryReview(latest[mode], opened[mode], ledgerEpoch(latest, mode), ledgerEpoch(opened, mode));
      return JSON.stringify(mergeState(latest, { ...latest, [mode]: proposed }, latest,
        { categoryMove: { from: "Food & drinks", to: "Shopping" } }));
    });
    const rejected = assert.rejects(deleting, /Cancel and review.*Nothing was changed/);
    const restored = await restoring;
    await rejected;
    assert.deepEqual(await f.b.read(), restored);
  }
});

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

test("first Add queued after restore/reset refuses a stale draft; explicit current-epoch review allows one append", async () => {
  for (const mode of ["personal", "demo"]) for (const cleared of [false, true]) {
    const f = setup(), opened = readState((await f.a.initialize()).raw),
      openedEpoch = ledgerEpoch(opened, mode), incoming = row("fresh-add");
    const restore = f.b.mutate((snapshot) => {
      const latest = readState(snapshot.raw);
      const target = { ...completeLedger(),
        transactions: cleared ? [] : [row("restored")],
        budgets: cleared ? {} : { "2026-11": { Other: 875 } } };
      return JSON.stringify(mergeState(latest, { ...latest, [mode]: target }, latest,
        { replaceMode: mode }));
    });
    // No notification/read synchronizes opened: this is a resumed tab's first
    // submit, not the retry which used to succeed after a rejected merge.
    const adding = f.a.mutate((snapshot) => {
      const latest = readState(snapshot.raw);
      assertNewTransactionReview(ledgerEpoch(latest, mode), openedEpoch);
      return JSON.stringify(mergeState(latest, { ...latest, mode,
        [mode]: appendNewTransaction(latest[mode], incoming, opened[mode].currency) }, latest));
    });
    const rejection = assert.rejects(adding, /Review and confirm.*draft is kept/);
    const restoredSnapshot = await restore;
    await rejection;
    assert.deepEqual(await f.b.read(), restoredSnapshot);
    const confirmedEpoch = ledgerEpoch(readState(restoredSnapshot.raw), mode);
    const savedSnapshot = await f.a.mutate((snapshot) => {
      const latest = readState(snapshot.raw);
      assertNewTransactionReview(ledgerEpoch(latest, mode), confirmedEpoch);
      return JSON.stringify({ ...latest, [mode]: appendNewTransaction(latest[mode], incoming, opened[mode].currency) });
    });
    const restored = readState(restoredSnapshot.raw), saved = readState(savedSnapshot.raw),
      otherMode = mode === "personal" ? "demo" : "personal";
    assert.deepEqual(saved[mode], { ...restored[mode],
      transactions: [...restored[mode].transactions, incoming] });
    assert.deepEqual(saved[otherMode], restored[otherMode]);
    assert.deepEqual(saved.categoryMoves, restored.categoryMoves);
    assert.deepEqual(savedSnapshot.reviewVersions, restoredSnapshot.reviewVersions);
    assert.equal(ledgerEpoch(saved, mode), ledgerEpoch(restored, mode));
    assert.notEqual(ledgerEpoch(saved, mode), openedEpoch, "restored-ledger notice baseline");
    assert.equal(savedSnapshot.revision, restoredSnapshot.revision + 1);
    await assert.rejects(f.a.mutate((snapshot) => {
      const latest = readState(snapshot.raw);
      latest[mode] = appendNewTransaction(latest[mode], incoming, opened[mode].currency);
      return JSON.stringify(latest);
    }), /already added/);
    assert.deepEqual(await f.b.read(), savedSnapshot);
  }
});

test("Delete queued after same-id restore rejects the changed row without touching the restored snapshot", async () => {
  const f = setup(), reviewed = readState((await f.a.initialize()).raw).personal.transactions[0];
  const restore = f.b.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    return JSON.stringify(mergeState(latest, { ...latest, personal: { ...latest.personal,
      transactions: [{ ...reviewed, note: "Original backup note" }] } }, latest,
      { replaceMode: "personal" }));
  });
  const deletion = f.a.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    latest.personal = removeReviewedTransaction(latest.personal, reviewed);
    return JSON.stringify(latest);
  });
  const rejection = assert.rejects(deletion, /changed in another tab.*Reopen it before deleting/),
    restored = await restore;
  await rejection;
  assert.deepEqual(await f.a.read(), restored);
});

test("Save queued after same-id restore rejects the reviewed row without touching restored data", async () => {
  const f = setup(), opened = readState((await f.a.initialize()).raw),
    reviewed = opened.personal.transactions[0], draft = { ...reviewed, amount: 22000 };
  const restore = f.b.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    return JSON.stringify(mergeState(latest, { ...latest, personal: { ...latest.personal,
      transactions: [{ ...reviewed, amount: 11000 }] } }, latest,
      { replaceMode: "personal" }));
  });
  const saving = f.a.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    const next = replaceReviewedTransaction(latest.personal, reviewed, draft);
    return JSON.stringify(mergeState(latest, { ...latest, personal: next }, latest));
  });
  const rejection = assert.rejects(saving, /changed or was deleted.*Your draft is kept/),
    restored = await restore;
  await rejection;
  assert.deepEqual(await f.a.read(), restored);
});

test("Save and Delete queued after restore both accept unchanged reviewed rows without reviving unrelated data", async () => {
  for (const mode of ["personal", "demo"]) for (const action of ["save", "delete"])
    for (const identical of [false, true]) {
      const initial = state();
      initial.mode = mode;
      initial[mode] = { ...completeLedger(),
        transactions: [row("R1"), row("R2"), row("R3")],
        budgets: { "2026-11": { Other: 900 } } };
      const f = setup(JSON.stringify(initial)), backup = readState((await f.a.initialize()).raw);
      if (!identical) await f.b.mutate((snapshot) => {
        const latest = readState(snapshot.raw);
        latest[mode].transactions.push(row("R4"));
        return JSON.stringify(latest);
      });
      const reviewed = backup[mode].transactions[0], draft = { ...reviewed, amount: 33000 },
        restore = f.b.mutate((snapshot) => {
          const latest = readState(snapshot.raw);
          return JSON.stringify(mergeState(latest, { ...latest, [mode]: backup[mode] }, latest,
            { replaceMode: mode }));
        }),
        mutation = f.a.mutate((snapshot) => {
          const latest = readState(snapshot.raw), target = latest[mode],
            next = action === "save" ? replaceReviewedTransaction(target, reviewed, draft)
              : removeReviewedTransaction(target, reviewed);
          return JSON.stringify(mergeState(latest, { ...latest, [mode]: next }, latest));
        });
      const restoredSnapshot = await restore, savedSnapshot = await mutation,
        restored = readState(restoredSnapshot.raw), saved = readState(savedSnapshot.raw),
        otherMode = mode === "personal" ? "demo" : "personal";
      assert.notEqual(ledgerEpoch(restored, mode), ledgerEpoch(backup, mode));
      assert.deepEqual(saved[mode], { ...restored[mode], transactions: action === "save"
        ? [draft, ...restored[mode].transactions.slice(1)] : restored[mode].transactions.slice(1) });
      assert.deepEqual(saved[otherMode], restored[otherMode]);
      assert.deepEqual(saved.ledgerEpochs, restored.ledgerEpochs);
      assert.deepEqual(saved.categoryMoves, restored.categoryMoves);
      assert.deepEqual(savedSnapshot.reviewVersions, restoredSnapshot.reviewVersions);
      assert.equal(savedSnapshot.revision, restoredSnapshot.revision + 1);
      assert.deepEqual(await f.b.read(), savedSnapshot);
      // Allowing reviewed row actions does not revive an old Undo authority.
      assert.throws(() => assertLedgerEpoch(saved, mode, ledgerEpoch(backup, mode)),
        /old action is no longer available/);
    }
});

test("unchanged-row Save after a currency-changing restore rejects without committing the draft", async () => {
  const f = setup(), opened = readState((await f.a.initialize()).raw),
    reviewed = opened.personal.transactions[0], draft = { ...reviewed, amount: 33000 };
  const restore = f.b.mutate((snapshot) => {
    const latest = readState(snapshot.raw);
    return JSON.stringify(mergeState(latest, { ...latest, personal: { ...latest.personal,
      currency: "USD" } }, latest, { replaceMode: "personal" }));
  });
  const saving = f.a.mutate((snapshot) => {
    const latest = readState(snapshot.raw), target = latest.personal,
      next = replaceReviewedTransaction(target, reviewed, draft);
    assertTransactionCurrency(target, opened.personal.currency);
    return JSON.stringify(mergeState(latest, { ...latest, personal: next }, latest));
  });
  const rejection = assert.rejects(saving, /currency changed to USD.*your draft is kept/),
    restored = await restore;
  await rejection;
  assert.deepEqual(await f.a.read(), restored);
  assert.equal(draft.amount, 33000);
});

test("observing a currency restore cannot relabel an Add or Edit draft; explicit review permits one retry", async () => {
  for (const mode of ["personal", "demo"]) for (const action of ["add", "edit"])
    for (const [enteredCurrency, restoredCurrency] of [["VND", "USD"], ["USD", "VND"]]) {
      const initial = state();
      initial.mode = mode;
      initial[mode].currency = enteredCurrency;
      const f = setup(JSON.stringify(initial)), opened = readState((await f.a.initialize()).raw),
        original = opened[mode].transactions[0] || row("reviewed");
      if (action === "edit" && !opened[mode].transactions.length) {
        await f.b.mutate((snapshot) => {
          const latest = readState(snapshot.raw);
          latest[mode].transactions = [original];
          return JSON.stringify(latest);
        });
      }
      const draft = { ...original, id: action === "add" ? "new-draft" : original.id,
        amount: 95000, note: "Keep this typed note" };
      const restored = await f.b.mutate((snapshot) => {
        const latest = readState(snapshot.raw);
        return JSON.stringify(mergeState(latest, { ...latest, [mode]: {
          ...latest[mode], currency: restoredCurrency,
        } }, latest, { replaceMode: mode }));
      });
      // The UI has received the new snapshot; only the draft's captured unit
      // can still distinguish the typed amount from a newly entered one.
      assert.equal(readState((await f.a.read()).raw)[mode].currency, restoredCurrency);
      const commit = (reviewedCurrency) => f.a.mutate((snapshot) => {
        const latest = readState(snapshot.raw), target = latest[mode];
        assertTransactionCurrency(target, reviewedCurrency);
        latest[mode] = action === "add" ? appendNewTransaction(target, draft, reviewedCurrency)
          : replaceReviewedTransaction(target, original, draft);
        return JSON.stringify(mergeState(readState(snapshot.raw), latest, readState(snapshot.raw)));
      });
      await assert.rejects(commit(enteredCurrency), /currency changed.*your draft is kept/);
      assert.deepEqual(await f.b.read(), restored, "refusal writes nothing");
      assert.equal(draft.amount, 95000);
      assert.equal(draft.note, "Keep this typed note");
      const saved = await commit(restoredCurrency), final = readState(saved.raw);
      assert.equal(final[mode].transactions.filter((t) => t.id === draft.id).length, 1);
      assert.deepEqual(final[mode].transactions.find((t) => t.id === draft.id), draft);
      const otherMode = mode === "personal" ? "demo" : "personal";
      assert.deepEqual(final[otherMode], readState(restored.raw)[otherMode]);
      assert.deepEqual(saved.reviewVersions, restored.reviewVersions);
      assert.equal(saved.revision, restored.revision + 1);
    }
});

test("queued Delete creates current-epoch Undo, which still refuses a subsequent restore", async () => {
  for (const mode of ["personal", "demo"]) for (const restoreAgain of [false, true]) {
    const initial = state();
    initial.mode = mode;
    initial[mode].transactions = [row("R1"), row("R2"), row("R3")];
    const f = setup(JSON.stringify(initial)), backup = readState((await f.a.initialize()).raw),
      reviewed = backup[mode].transactions[0];
    await f.b.mutate((snapshot) => {
      const latest = readState(snapshot.raw);
      latest[mode].transactions.push(row("R4"));
      return JSON.stringify(latest);
    });
    const restore = f.b.mutate((snapshot) => {
      const latest = readState(snapshot.raw);
      return JSON.stringify(mergeState(latest, { ...latest, [mode]: backup[mode] }, latest,
        { replaceMode: mode }));
    });
    let originalIds;
    const deletion = f.a.mutate((snapshot) => {
      const latest = readState(snapshot.raw), target = latest[mode],
        next = removeReviewedTransaction(target, reviewed);
      originalIds = new Set(target.transactions.map((t) => t.id));
      return JSON.stringify(mergeState(latest, { ...latest, [mode]: next }, latest));
    });
    await restore;
    const deletedSnapshot = await deletion, deleted = readState(deletedSnapshot.raw),
      undoEpoch = ledgerEpoch(deleted, mode);
    assert.notEqual(undoEpoch, ledgerEpoch(backup, mode));
    assert.deepEqual(deleted[mode].transactions, [row("R2"), row("R3")]);
    assert.throws(() => assertLedgerEpoch(deleted, mode, ledgerEpoch(backup, mode)),
      /old action is no longer available/);
    const beforeUndo = restoreAgain ? await f.b.mutate((snapshot) => {
      const latest = readState(snapshot.raw);
      return JSON.stringify(mergeState(latest, latest, latest, { replaceMode: mode }));
    }) : deletedSnapshot;
    const undo = () => f.a.mutate((snapshot) => {
      const latest = readState(snapshot.raw);
      assertLedgerEpoch(latest, mode, undoEpoch);
      const next = restoreDeletedTransaction(latest[mode], reviewed, originalIds);
      return JSON.stringify(mergeState(latest, { ...latest, [mode]: next }, latest));
    });
    if (restoreAgain) {
      await assert.rejects(undo(), /old action is no longer available/);
      assert.deepEqual(await f.b.read(), beforeUndo);
    } else {
      const undone = await undo();
      assert.deepEqual(readState(undone.raw), { ...deleted, [mode]: { ...deleted[mode],
        transactions: [row("R2"), row("R3"), row("R1")] } });
      assert.deepEqual(undone.reviewVersions, deletedSnapshot.reviewVersions);
      assert.deepEqual(await f.b.read(), undone);
    }
  }
});
