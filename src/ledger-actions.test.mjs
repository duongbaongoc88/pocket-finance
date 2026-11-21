import test from "node:test";
import assert from "node:assert/strict";
import { emptyLedger, validateLedger } from "./finance.mjs";
import {
  appendImport,
  restoreDeletedTransaction,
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

test("delete Undo sees a re-imported reference in the latest ledger, even after amount edits", () => {
  const deleted = transaction("old"),
    reimported = { ...transaction("new"), amount: 5 };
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
