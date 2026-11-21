import test from "node:test";
import assert from "node:assert/strict";
import { emptyLedger, categoryList } from "./finance.mjs";
import { readState, mergeState } from "./storage.mjs";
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
