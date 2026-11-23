import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyLedger,
  validateLedger,
  withImportSource,
  deduplicate,
  readCSV,
  guessMapping,
  mapRows,
} from "./finance.mjs";
import {
  appendImport,
  appendConfirmedImport,
  restoreDeletedTransaction,
  removeReviewedTransaction,
  appendNewTransaction,
  replaceReviewedTransaction,
  assertTransactionCurrency,
  undoImport,
} from "./ledger-actions.mjs";

const transaction = (id, reference = "ISO-03") => ({
  id,
  date: "2026-11-20",
  type: "expense",
  amount: 4.5,
  description: "Café, downtown",
  category: "Food & drinks",
  note: "Receipt",
  ...(reference ? { reference } : {}),
});
const ledger = (transactions) => ({
  ...emptyLedger(),
  currency: "USD",
  transactions,
});

test("new Add appends once to the canonical ledger without reviving cached records or budgets", () => {
  const incoming = transaction("incoming"),
    current = { ...ledger([transaction("restored")]),
      budgets: { "2026-11": { Other: 42 } } },
    before = structuredClone(current);
  const saved = appendNewTransaction(current, incoming, "USD");
  assert.deepEqual(saved, { ...before, transactions: [...before.transactions, incoming] });
  assert.deepEqual(current, before);
  assert.throws(() => appendNewTransaction(saved, incoming, "USD"), /already added/);
  assert.equal(saved.transactions.length, 2);
});

test("new Add does not silently reinterpret an amount under a different canonical currency", () => {
  const current = ledger([]), before = structuredClone(current);
  assert.throws(() => appendNewTransaction(current, transaction("incoming"), "VND"),
    /currency changed to USD.*Review the amount/);
  assert.deepEqual(current, before);
});

test("a reviewed Save cannot reinterpret its draft in a different canonical currency", () => {
  const reviewed = transaction("reviewed"), draft = { ...reviewed, amount: 33 },
    current = ledger([reviewed]), before = structuredClone(current);
  assert.deepEqual(replaceReviewedTransaction(current, reviewed, draft).transactions, [draft]);
  assert.throws(() => assertTransactionCurrency(current, "VND"),
    /currency changed to USD.*your draft is kept/);
  assert.deepEqual(current, before);
  assert.doesNotThrow(() => assertTransactionCurrency(current, "USD"));
});

test("new Add checks category availability and type against the current ledger", () => {
  for (const current of [
    { ...ledger([]), categories: ["Other"] },
    { ...ledger([]), categoryTypes: { "Food & drinks": "income" } },
  ]) {
    const before = structuredClone(current);
    assert.throws(() => appendNewTransaction(current, transaction("incoming"), "USD"),
      /category is no longer available/);
    assert.deepEqual(current, before);
  }
});

test("new Add still permits distinct identical purchases", () => {
  const original = transaction("first", ""), incoming = { ...original, id: "second" };
  assert.deepEqual(appendNewTransaction(ledger([original]), incoming, "USD").transactions,
    [original, incoming]);
});

test("stale Delete reports an absent transaction without changing the replacement ledger", () => {
  const current = ledger([transaction("restored")]), before = structuredClone(current);
  assert.throws(() => removeReviewedTransaction(current, transaction("gone")),
    /no longer exists.*Nothing was deleted/);
  assert.deepEqual(current, before);
});

test("stale Save rejects missing or changed reviewed rows without overwriting restored values", () => {
  const reviewed = transaction("reviewed"), draft = { ...reviewed, note: "Unsaved draft" };
  for (const transactions of [[], [{ ...reviewed, amount: 11 }]]) {
    const current = ledger(transactions), before = structuredClone(current);
    assert.throws(() => replaceReviewedTransaction(current, reviewed, draft),
      /changed or was deleted.*Reopen it before saving/);
    assert.deepEqual(current, before);
  }
});

test("reviewed Save changes only its row and preserves unrelated canonical additions and budgets", () => {
  const reviewed = transaction("reviewed"), draft = { ...reviewed, note: "New note" },
    current = { ...ledger([reviewed, transaction("added-elsewhere")]),
      budgets: { "2026-11": { Other: 125 } } },
    before = structuredClone(current);
  assert.deepEqual(replaceReviewedTransaction(current, reviewed, draft),
    { ...before, transactions: [draft, before.transactions[1]] });
  assert.deepEqual(current, before);
});

test("stale Delete preserves another tab's edits to the reviewed transaction", () => {
  const reviewed = transaction("reviewed"),
    current = ledger([{ ...reviewed, amount: 9.85 }]),
    before = structuredClone(current);
  assert.throws(() => removeReviewedTransaction(current, reviewed),
    /changed in another tab/);
  assert.deepEqual(current, before);
});

test("Delete removes only the unchanged reviewed row and preserves unrelated ledger data", () => {
  const reviewed = transaction("reviewed"),
    current = { ...ledger([reviewed, transaction("kept")]),
      budgets: { "2026-11": { Other: 125 } } },
    before = structuredClone(current);
  const saved = removeReviewedTransaction(current, reviewed);
  assert.deepEqual(saved, { ...before, transactions: [transaction("kept")] });
  assert.deepEqual(current, before);
});

test("CSV import rejects stale or missing currency consent without changing the latest ledger", () => {
  for (const [reviewed, current] of [["VND", "USD"], ["USD", "VND"], [null, "USD"], [undefined, "VND"]]) {
    const latest = { ...ledger([transaction("kept")]), currency: current };
    const before = JSON.stringify(latest);
    assert.throws(
      () => appendConfirmedImport(latest, [transaction("incoming", "new")], reviewed),
      /Confirm the statement currency again/,
    );
    assert.equal(JSON.stringify(latest), before);
  }
});

test("fresh currency consent imports exact rows and preserves current ledger changes", () => {
  for (const currency of ["USD", "VND"]) {
    const latest = { ...ledger([transaction("kept")]), currency };
    const incoming = { ...transaction("incoming", "new"), amount: currency === "VND" ? 4500 : 4.5 };
    const saved = appendConfirmedImport(latest, [incoming], currency);
    assert.equal(saved.currency, currency);
    assert.deepEqual(saved.transactions, [...latest.transactions, incoming]);
    assert.equal(latest.transactions.length, 1);
  }
});

test("delete Undo refuses unknown category changes without guessing or changing the ledger", () => {
  const current = ledger([]);
  const before = JSON.stringify(current);
  assert.throws(
    () =>
      restoreDeletedTransaction(
        current,
        { ...transaction("missing"), category: "Gym" },
        new Set(),
      ),
    /category was removed/,
  );
  assert.equal(JSON.stringify(current), before);
});

test("reused bank references never hide an unrelated charge or block delete Undo", () => {
  const parse = (csv) => {
    const file = readCSV(csv);
    return mapRows(file.rows, guessMapping(file.headers), { currency: "USD" })
      .valid;
  };
  const metro = parse(
    "Date,Description,Amount,Reference\n2026-11-05,Metro ride,-2.75,ISO-01",
  )[0];
  const charge = parse(
    "Date,Description,Amount,Reference\n2026-11-11,Unrelated card charge,-43.25,ISO-01",
  )[0];
  assert.equal(deduplicate([charge], [metro]).added.length, 1);
  assert.equal(appendImport(ledger([metro]), [charge]).transactions.length, 2);
  const restored = restoreDeletedTransaction(
    ledger([charge]),
    metro,
    new Set([metro.id]),
  );
  assert.equal(restored.transactions.length, 2);
  assert.equal(
    restored.transactions.reduce((sum, t) => sum + t.amount, 0),
    46,
  );
  // Even a same-day reuse must not be mistaken for the original purchase.
  assert.equal(
    deduplicate(
      [{ ...charge, date: metro.date, importSource: undefined }],
      [metro],
    ).added.length,
    1,
  );
});

test("original and edited CSV copies are recognized after edits, backup and reload", () => {
  const original = withImportSource(transaction("original", "ISO-01"));
  const edited = {
    ...original,
    date: "2026-11-21",
    amount: 3.25,
    description: "Reconciled ride",
    type: "income",
  };
  const reloaded = validateLedger(JSON.parse(JSON.stringify(ledger([edited]))));
  assert.deepEqual(
    reloaded.transactions[0].importSource,
    original.importSource,
  );
  assert.equal(
    deduplicate([{ ...original, id: "bank-copy" }], reloaded.transactions)
      .skipped,
    1,
  );
  assert.equal(
    deduplicate(
      [{ ...edited, id: "export-copy", importSource: undefined }],
      reloaded.transactions,
    ).skipped,
    1,
  );
  assert.throws(
    () => appendImport(reloaded, [{ ...original, id: "bank-copy" }]),
    /another tab/,
  );
  assert.strictEqual(
    restoreDeletedTransaction(reloaded, original, new Set([original.id])),
    reloaded,
  );
});

test("the first edit of a legacy imported row preserves its pre-edit bank identity", () => {
  const original = transaction("legacy", "ISO-01");
  const edited = withImportSource(
    { ...original, amount: 3.25, date: "2026-11-22" },
    original,
  );
  assert.equal(
    deduplicate([{ ...original, id: "bank-copy" }], [edited]).skipped,
    1,
  );
  assert.equal(
    deduplicate(
      [{ ...original, amount: 43.25, description: "Other charge" }],
      [edited],
    ).added.length,
    1,
  );
});

test("invalid import provenance is rejected without altering the original ledger", () => {
  for (const importSource of [
    null,
    [],
    {},
    { ...withImportSource(transaction("a")).importSource, amount: -1 },
  ]) {
    const candidate = ledger([{ ...transaction("bad"), importSource }]);
    const before = JSON.stringify(candidate);
    assert.throws(() => validateLedger(candidate), /import identity/);
    assert.equal(JSON.stringify(candidate), before);
  }
});

test("delete Undo sees a re-imported reference in the latest ledger, even after amount edits", () => {
  const deleted = withImportSource(transaction("old")),
    reimported = { ...withImportSource(transaction("new")), amount: 5 };
  const latest = ledger([reimported]);
  const restored = restoreDeletedTransaction(latest, deleted, new Set(["old"]));
  assert.strictEqual(restored, latest);
  assert.equal(
    restored.transactions.reduce((sum, t) => sum + t.amount, 0),
    5,
  );
});

test("delete Undo preserves intentional pre-existing identical purchases", () => {
  const deleted = transaction("old", ""),
    repeat = transaction("repeat", "");
  const latest = ledger([repeat, transaction("unrelated", "ISO-02")]);
  const restored = restoreDeletedTransaction(
    latest,
    deleted,
    new Set(["old", "repeat"]),
  );
  assert.deepEqual(
    restored.transactions.map((t) => t.id),
    ["repeat", "unrelated", "old"],
  );
  assert.strictEqual(
    restoreDeletedTransaction(restored, deleted, new Set(["old", "repeat"])),
    restored,
  );
});

test("delete Undo does not duplicate a reference-free row re-imported after deletion", () => {
  const latest = ledger([transaction("new", "")]);
  assert.strictEqual(
    restoreDeletedTransaction(latest, transaction("old", ""), new Set(["old"])),
    latest,
  );
});

test("import rechecks duplicates against the latest ledger and respects explicit overrides", () => {
  const latest = ledger([transaction("existing")]),
    incoming = transaction("incoming");
  assert.throws(() => appendImport(latest, [incoming]), /another tab/);
  assert.equal(latest.transactions.length, 1);
  assert.equal(
    appendImport(latest, [incoming], new Set([incoming.id])).transactions
      .length,
    2,
  );
  assert.equal(
    appendImport(latest, [transaction("distinct", "ISO-04")]).transactions
      .length,
    2,
  );
});

test("batch Undo removes only the original import IDs and preserves later records and budgets", () => {
  const imported = [
    transaction("imported-1"),
    transaction("imported-2", "ISO-04"),
  ];
  const latest = validateLedger(
    ledger([...imported, transaction("later", "ISO-05")]),
  );
  latest.budgets = { "2026-11": { "Food & drinks": 500 } };
  const undone = undoImport(latest, imported);
  assert.deepEqual(
    undone.transactions.map((t) => t.id),
    ["later"],
  );
  assert.deepEqual(undone.budgets, latest.budgets);
  assert.equal(undone.currency, "USD");
  assert.equal(latest.transactions.length, 3);
  assert.deepEqual(
    undoImport(undone, imported).transactions,
    undone.transactions,
  );
});

test("batch Undo refuses to remove any row if an imported record was edited", () => {
  const imported = [
    transaction("imported-1"),
    transaction("imported-2", "ISO-04"),
  ];
  for (const change of [
    { amount: 5 },
    { description: "Edited" },
    { note: "New note" },
    { category: "Other" },
  ]) {
    const latest = ledger([
      imported[0],
      { ...imported[1], ...change },
      transaction("later", "ISO-05"),
    ]);
    const before = JSON.stringify(latest);
    assert.throws(() => undoImport(latest, imported), /edited after import/);
    assert.equal(JSON.stringify(latest), before);
  }
});
