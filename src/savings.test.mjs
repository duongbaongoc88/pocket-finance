import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultSavingsPlan,
  savingsPlanErrors,
  validateSavingsPlan,
  splitAmount,
  savingsSummary,
} from "./savings.mjs";
import { emptyLedger, validateLedger } from "./finance.mjs";
import { mergeState, readState } from "./storage.mjs";

const tx = (id, date, type, amount) => ({ id, date, type, amount, description: "Entry", category: type === "income" ? "Salary" : "Other", note: "" });

test("splits add up exactly to the amount", () => {
  const funds = defaultSavingsPlan().funds;
  assert.deepEqual(splitAmount(1000001, funds, "VND"), [500001, 300000, 200000]);
  assert.deepEqual(splitAmount(10.01, funds, "USD"), [5.01, 3, 2]);
  const thirds = [{ percent: 34 }, { percent: 33 }, { percent: 33 }];
  assert.equal(splitAmount(100, thirds, "VND").reduce((a, b) => a + b), 100);
  assert.deepEqual(splitAmount(-500, funds, "VND"), [0, 0, 0]);
});

test("summary splits this month and savings so far, with an emergency target", () => {
  const transactions = [
    tx("a", "2026-11-01", "income", 30000000),
    tx("b", "2026-11-02", "expense", 10000000),
    tx("c", "2026-12-01", "income", 30000000),
    tx("d", "2026-12-02", "expense", 20000000),
    tx("e", "2027-01-02", "expense", 99000000),
  ];
  const s = savingsSummary(transactions, "2026-12", defaultSavingsPlan(), "VND");
  assert.equal(s.thisMonth, 10000000);
  assert.equal(s.soFar, 30000000);
  assert.deepEqual(s.funds.map((f) => f.thisMonth), [5000000, 3000000, 2000000]);
  assert.deepEqual(s.funds.map((f) => f.soFar), [15000000, 9000000, 6000000]);
  assert.equal(s.funds[0].target, 90000000);
  assert.equal(s.funds[1].target, undefined);
});

test("form errors require names, whole percents and a 100% total", () => {
  assert.deepEqual(savingsPlanErrors(defaultSavingsPlan()), {});
  const plan = { ...defaultSavingsPlan(), funds: [{ id: "a", name: "A", percent: "60" }, { id: "b", name: "a", percent: "30" }] };
  assert.ok(savingsPlanErrors(plan)["name-1"]);
  plan.funds[1].name = "B";
  assert.match(savingsPlanErrors(plan).total, /90%/);
  plan.funds[1].percent = "4.5";
  assert.ok(savingsPlanErrors(plan)["percent-1"]);
});

test("backups validate the plan and older backups still restore", () => {
  const ledger = { ...emptyLedger(), savingsPlan: defaultSavingsPlan() };
  assert.deepEqual(validateLedger(ledger).savingsPlan, defaultSavingsPlan());
  assert.equal(validateLedger(emptyLedger()).savingsPlan, undefined);
  const bad = structuredClone(ledger);
  bad.savingsPlan.funds[0].percent = 40;
  assert.throws(() => validateLedger(bad), /100%/);
  assert.throws(() => validateSavingsPlan({ ...defaultSavingsPlan(), emergencyFund: "missing" }));
  assert.equal(validateSavingsPlan({ ...defaultSavingsPlan(), emergencyFund: null }).emergencyFund, null);
});

test("tabs merge the plan and recovery keeps a valid plan", () => {
  const base = { mode: "personal", personal: emptyLedger(), demo: emptyLedger() };
  const next = structuredClone(base);
  next.personal.savingsPlan = defaultSavingsPlan();
  const latest = structuredClone(base);
  latest.personal.transactions.push(tx("a", "2026-12-01", "income", 5));
  const merged = mergeState(base, next, latest);
  assert.deepEqual(merged.personal.savingsPlan, defaultSavingsPlan());
  assert.equal(merged.personal.transactions.length, 1);
  const other = structuredClone(base);
  other.personal.savingsPlan = { ...defaultSavingsPlan(), emergencyMonths: 3 };
  assert.throws(() => mergeState(base, next, other), /another tab/);
  const raw = JSON.stringify({ ...merged, personal: { ...merged.personal, transactions: [{ broken: true }] } });
  const recovered = readState(raw);
  assert.deepEqual(recovered.personal.savingsPlan, defaultSavingsPlan());
});
