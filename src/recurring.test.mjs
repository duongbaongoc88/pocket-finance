import test from "node:test";
import assert from "node:assert/strict";
import { emptyLedger, validateLedger } from "./finance.mjs";
import { readState, mergeState } from "./storage.mjs";
import { changeCategory, undoCategoryRemoval } from "./categories.mjs";
import {
  occurrenceAfter,
  nextOccurrence,
  dueDates,
  dueItems,
  ruleFromTransaction,
  addRecurring,
  applyOccurrences,
  undoOccurrences,
  removeRecurring,
  restoreRecurring,
} from "./recurring.mjs";

const tx = { id: "t", date: "2026-01-31", type: "expense", amount: 500, description: "Rent", category: "Home & bills", note: "" };
const rule = (over = {}) => ({ ...ruleFromTransaction(tx, "monthly", "r1"), ...over });
const ledger = (recurring = [rule()]) => ({ ...emptyLedger(), recurring });

test("monthly rules keep their start day and clamp to short months", () => {
  const r = rule();
  assert.equal(r.next, "2026-02-28");
  assert.equal(occurrenceAfter(r, "2026-02-28"), "2026-03-31");
  assert.equal(occurrenceAfter(r, "2026-12-31"), "2027-01-31");
  assert.deepEqual(dueDates(r, "2026-05-01"), ["2026-02-28", "2026-03-31", "2026-04-30"]);
});

test("weekly and yearly rules, end dates and the last supported date", () => {
  const weekly = ruleFromTransaction({ ...tx, date: "2026-12-28" }, "weekly", "w");
  assert.equal(weekly.next, "2027-01-04");
  const leap = ruleFromTransaction({ ...tx, date: "2028-02-29" }, "yearly", "y");
  assert.equal(leap.next, "2029-02-28");
  assert.equal(occurrenceAfter(leap, "2031-02-28"), "2032-02-29");
  assert.equal(nextOccurrence({ ...rule(), end: "2026-03-15" }, "2026-02-28"), null);
  assert.equal(nextOccurrence(weekly, "2200-12-30"), null);
  assert.deepEqual(dueDates({ ...rule(), next: null }, "2030-01-01"), []);
});

test("adding and skipping occurrences advances the rule exactly once", () => {
  let id = 0;
  const newId = () => `p${++id}`;
  const start = ledger();
  const items = dueItems(start, "2026-04-01");
  assert.deepEqual(items.map((i) => i.date), ["2026-02-28", "2026-03-31"]);
  const { ledger: added, posted } = applyOccurrences(start, items, { newId });
  assert.deepEqual(posted.map((t) => [t.id, t.date, t.amount, t.category]), [
    ["p1", "2026-02-28", 500, "Home & bills"],
    ["p2", "2026-03-31", 500, "Home & bills"],
  ]);
  assert.equal(added.recurring[0].next, "2026-04-30");
  assert.throws(() => applyOccurrences(added, items), /already handled/);
  const skipped = applyOccurrences(start, items.slice(0, 1), { skip: true });
  assert.equal(skipped.posted.length, 0);
  assert.equal(skipped.ledger.transactions.length, 0);
  assert.equal(skipped.ledger.recurring[0].next, "2026-03-31");
});

test("undo removes posted rows and restores the rule only if unchanged", () => {
  const start = ledger();
  const { ledger: added, posted } = applyOccurrences(start, dueItems(start, "2026-03-01"));
  const undone = undoOccurrences(added, start.recurring, added.recurring, posted);
  assert.deepEqual(undone.transactions, []);
  assert.deepEqual(undone.recurring, start.recurring);
  const edited = { ...added, transactions: [{ ...posted[0], amount: 1 }] };
  assert.throws(() => undoOccurrences(edited, start.recurring, added.recurring, posted), /Undo stopped/);
});

test("stop and restore a rule; category availability is checked", () => {
  const start = ledger([rule(), rule({ id: "r2" })]);
  const stopped = removeRecurring(start, start.recurring[0]);
  assert.deepEqual(stopped.recurring.map((r) => r.id), ["r2"]);
  assert.deepEqual(restoreRecurring(stopped, start.recurring[0], 0).recurring.map((r) => r.id), ["r1", "r2"]);
  assert.throws(() => removeRecurring(start, { ...start.recurring[0], amount: 1 }), /changed in another tab/);
  assert.throws(() => addRecurring(emptyLedger(), rule({ category: "Salary" })), /no longer an expense category/);
  assert.throws(() => addRecurring(start, rule()), /already exists/);
});

test("backups keep valid rules, reject invalid ones, and stay compatible", () => {
  const saved = validateLedger(JSON.parse(JSON.stringify(ledger([rule({ end: "2026-12-31" })]))));
  assert.deepEqual(saved.recurring, [rule({ end: "2026-12-31" })]);
  assert.equal("recurring" in validateLedger(emptyLedger()), false);
  for (const bad of [
    { frequency: "daily" },
    { next: "2025-01-01" },
    { end: "2026-02-01", next: "2026-03-31" },
    { category: "Missing" },
    { amount: 0 },
    { start: null },
    { end: null },
    { next: undefined },
  ])
    assert.throws(() => validateLedger(ledger([rule(bad)])), /recurring/);
  assert.throws(() => validateLedger(ledger([rule(), rule()])), /recurring/);
  assert.throws(() => validateLedger({ ...emptyLedger(), recurring: {} }), /recurring/);
});

test("unreadable saved rules are isolated in recovery mode", () => {
  const personal = ledger([rule(), rule({ id: "bad", frequency: "daily" })]);
  const state = readState(JSON.stringify({ mode: "personal", personal, demo: emptyLedger() }));
  assert.ok(state.recovery);
  assert.deepEqual(state.personal.recurring.map((r) => r.id), ["r1"]);
});

test("tabs merge independent rule changes and conflict on the same rule", () => {
  const base = { mode: "personal", personal: ledger(), demo: emptyLedger() };
  const a = structuredClone(base);
  a.personal.recurring.push(rule({ id: "r2" }));
  const b = structuredClone(base);
  b.personal = applyOccurrences(b.personal, [{ ruleId: "r1", date: "2026-02-28" }], { skip: true }).ledger;
  const merged = mergeState(base, b, a);
  assert.deepEqual(merged.personal.recurring.map((r) => [r.id, r.next]), [["r1", "2026-03-31"], ["r2", "2026-02-28"]]);
  const c = structuredClone(base);
  c.personal.recurring[0].amount = 900;
  assert.throws(() => mergeState(base, c, b), /another tab/);
});

test("renaming or removing a category updates rules, and undo restores them", () => {
  const before = ledger();
  const renamed = changeCategory(before, "Home & bills", "Housing");
  assert.equal(renamed.recurring[0].category, "Housing");
  const removed = changeCategory(before, "Home & bills", "Other", { remove: true });
  assert.equal(removed.recurring[0].category, "Other");
  const undone = undoCategoryRemoval(removed, before, removed, "Home & bills", "Other");
  assert.equal(undone.recurring[0].category, "Home & bills");
});
