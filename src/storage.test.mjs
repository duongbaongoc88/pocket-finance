import test from "node:test";
import assert from "node:assert/strict";
import { emptyLedger, categoryList } from "./finance.mjs";
import {
  readState,
  mergeState,
  ledgerEpoch,
  resetLedgerEpochs,
  assertLedgerEpoch,
} from "./storage.mjs";
import { restoreDeletedTransaction, undoImport } from "./ledger-actions.mjs";
const t = (id, description = id) => ({
  id,
  description,
  date: "2026-11-21",
  amount: 100,
  type: "expense",
  category: "Other",
  note: "",
});
const state = () => ({
  mode: "personal",
  personal: emptyLedger(),
  demo: emptyLedger(),
});
test("stale tabs merge independent additions and never resurrect a deleted record", () => {
  const base = state();
  base.personal.transactions = [t("rent")];
  const first = structuredClone(base);
  first.personal.transactions.push(t("groceries"));
  const stale = structuredClone(base);
  stale.personal.transactions.push(t("taxi"));
  const merged = mergeState(base, stale, first);
  assert.deepEqual(
    merged.personal.transactions.map((t) => t.id),
    ["rent", "groceries", "taxi"],
  );
  const deleted = structuredClone(merged);
  deleted.personal.transactions = deleted.personal.transactions.filter(
    (t) => t.id !== "rent",
  );
  const currency = structuredClone(merged);
  currency.personal.currency = "USD";
  const final = mergeState(merged, currency, deleted);
  assert.equal(
    final.personal.transactions.some((t) => t.id === "rent"),
    false,
  );
  assert.equal(final.personal.currency, "USD");
});
test("concurrent edits to the same transaction conflict instead of overwriting", () => {
  const base = state();
  base.personal.transactions = [t("a")];
  const a = structuredClone(base),
    b = structuredClone(base);
  a.personal.transactions[0].amount = 200;
  b.personal.transactions[0].amount = 300;
  assert.throws(() => mergeState(base, a, b), /another tab/);
});
test("a category deleted just before a stale draft save reports the category conflict", () => {
  const base = state();
  base.personal.categories = [...categoryList(base.personal), "Pet care"];
  const deleted = structuredClone(base),
    draft = structuredClone(base);
  deleted.personal.categories = deleted.personal.categories.filter(
    (c) => c !== "Pet care",
  );
  draft.personal.transactions.push({
    ...t("new-pet-entry"),
    category: "Pet care",
  });
  assert.throws(
    () => mergeState(base, draft, deleted),
    /category changed in another tab/,
  );
});
test("bad rows are isolated and original storage is retained with writes locked", () => {
  const s = state();
  s.personal.transactions = [
    t("good"),
    { ...t("bad"), category: "unrecognized" },
  ];
  const raw = JSON.stringify(s),
    recovered = readState(raw);
  assert.equal(recovered.personal.transactions.length, 1);
  assert.equal(recovered.personal.transactions[0].id, "good");
  assert.equal(recovered.recovery.raw, raw);
  assert.equal(recovered.recovery.skipped, 1);
  assert.throws(() => mergeState(recovered, state(), recovered), /locked/);
});
test("malformed JSON never becomes a writable empty ledger", () => {
  const raw = "{broken",
    s = readState(raw);
  assert.equal(s.recovery.raw, raw);
  assert.throws(() => mergeState(s, state(), s));
});
test("restore conflicts with concurrent changes, not silently replacing them", () => {
  const s = state(),
    next = structuredClone(s),
    latest = structuredClone(s);
  latest.personal.transactions = [t("new")];
  assert.throws(
    () => mergeState(s, next, latest, { replaceMode: "personal" }),
    /another tab/,
  );
});
test("cross-tab clear and restore invalidate old delete and import Undo without changing the replacement", () => {
  const before = state(),
    deleted = t("deleted"),
    imported = t("imported");
  before.personal.transactions = [imported];
  const oldEpoch = ledgerEpoch(before, "personal");
  for (const transactions of [[], [t("backup-only")], [imported]]) {
    const next = structuredClone(before);
    next.personal = { ...emptyLedger(), transactions };
    const saved = readState(
      JSON.stringify(
        mergeState(before, next, before, { replaceMode: "personal" }),
      ),
    );
    const untouched = JSON.stringify(saved);
    for (const undo of [
      (ledger) =>
        restoreDeletedTransaction(
          ledger,
          deleted,
          new Set([deleted.id, imported.id]),
        ),
      (ledger) => undoImport(ledger, [imported]),
    ]) {
      assert.throws(() => {
        assertLedgerEpoch(saved, "personal", oldEpoch);
        saved.personal = undo(saved.personal);
      }, /cleared, restored, or recovered/);
      assert.equal(JSON.stringify(saved), untouched);
    }
    // The other ledger's actions are independent of the replacement.
    assert.doesNotThrow(() =>
      assertLedgerEpoch(saved, "demo", ledgerEpoch(before, "demo")),
    );
  }
});
test("even replacing an identical empty ledger rotates its identity and rejects stale drafts", () => {
  const base = state();
  const cleared = mergeState(base, structuredClone(base), base, {
    replaceMode: "personal",
  });
  const again = mergeState(cleared, structuredClone(cleared), cleared, {
    replaceMode: "personal",
  });
  assert.notEqual(
    ledgerEpoch(base, "personal"),
    ledgerEpoch(cleared, "personal"),
  );
  assert.notEqual(
    ledgerEpoch(cleared, "personal"),
    ledgerEpoch(again, "personal"),
  );
  const stale = structuredClone(base);
  stale.personal.transactions.push(t("stale-addition"));
  assert.throws(() => mergeState(base, stale, cleared), /another tab/);
  assert.throws(
    () => mergeState(base, base, cleared, { replaceMode: "personal" }),
    /another tab/,
  );
  const other = structuredClone(base);
  other.demo.transactions.push(t("demo-addition"));
  const independent = mergeState(base, other, cleared);
  assert.deepEqual(independent.personal, cleared.personal);
  assert.equal(independent.demo.transactions[0].id, "demo-addition");
  assert.equal(
    ledgerEpoch(independent, "personal"),
    ledgerEpoch(cleared, "personal"),
  );
});
test("ordinary cross-tab changes preserve Undo identity and safe restore behavior", () => {
  const base = resetLedgerEpochs(state()),
    next = structuredClone(base);
  next.personal.transactions.push(t("unrelated"));
  next.personal.currency = "USD";
  const saved = readState(JSON.stringify(mergeState(base, next, base)));
  assert.doesNotThrow(() =>
    assertLedgerEpoch(saved, "personal", ledgerEpoch(base, "personal")),
  );
  const restored = restoreDeletedTransaction(
    saved.personal,
    t("deleted"),
    new Set(["deleted"]),
  );
  assert.deepEqual(
    restored.transactions.map((row) => row.id),
    ["unrelated", "deleted"],
  );
  assert.equal(restored.currency, "USD");
  assert.deepEqual(saved.ledgerEpochs, base.ledgerEpochs);
});
test("recovery replaces both ledger identities without changing financial data or backup shape", () => {
  const base = resetLedgerEpochs(state());
  const recovered = resetLedgerEpochs(base);
  for (const mode of ["personal", "demo"]) {
    assert.throws(
      () => assertLedgerEpoch(recovered, mode, ledgerEpoch(base, mode)),
      /no longer available/,
    );
    assert.deepEqual(recovered[mode], base[mode]);
    assert.equal(Object.hasOwn(recovered[mode], "ledgerEpochs"), false);
  }
});
test("unreadable ledger identities stay read-only with the original intact", () => {
  for (const ledgerEpochs of [null, [], {}, { personal: 42, demo: "legacy" }]) {
    const raw = JSON.stringify({ ...state(), ledgerEpochs });
    const result = readState(raw);
    assert.equal(result.recovery.raw, raw);
    assert.throws(
      () => assertLedgerEpoch(result, "personal", "legacy"),
      /no longer available/,
    );
  }
});
