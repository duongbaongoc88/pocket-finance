import test from "node:test";
import assert from "node:assert/strict";
import { budgetMonth, budgetHistory, monthPace, suggestedBudget } from "./budget-review.mjs";

const tx = (date, category, amount, type = "expense") => ({ id: date + category + amount, date, type, amount, description: "x", category, note: "" });
const transactions = [
  tx("2026-09-10", "Food & drinks", 3000000),
  tx("2026-10-05", "Food & drinks", 5000000),
  tx("2026-10-06", "Transport", 900000),
  tx("2026-11-03", "Food & drinks", 4000000),
  tx("2026-12-02", "Food & drinks", 2500000),
  tx("2026-12-03", "Shopping", 400000),
  tx("2026-12-04", "Transport", 1100000),
  tx("2026-12-05", "Salary", 30000000, "income"),
];

test("pace only applies to the month in progress", () => {
  assert.deepEqual(monthPace("2026-12", "2026-12-10"), { day: 10, days: 31, share: 10 / 31 });
  assert.equal(monthPace("2026-11", "2026-12-10"), null);
});

test("month rows compare target with actual and flag pace", () => {
  const budget = { "Food & drinks": 4000000, Transport: 1000000, Health: 500000 };
  const { rows } = budgetMonth(transactions, budget, "2026-12", ["Food & drinks", "Transport", "Health", "Travel"], "2026-12-10");
  assert.deepEqual(rows.map((r) => [r.category, r.status, r.percent, r.difference]), [
    ["Transport", "over", 110, -100000],
    ["Food & drinks", "ahead", 63, 1500000],
    ["Health", "on-track", 0, 500000],
    ["Shopping", "no-target", null, -400000],
  ]);
  const past = budgetMonth(transactions, budget, "2026-12", [], "2027-01-02").rows;
  assert.equal(past.find((r) => r.category === "Food & drinks").status, "on-track");
});

test("history counts finished months with a target", () => {
  const budgets = {
    "2026-10": { "Food & drinks": 4000000 },
    "2026-11": { "Food & drinks": 4000000, Transport: 1000000 },
    "2026-12": { "Food & drinks": 4000000 },
  };
  const h = budgetHistory(transactions, budgets, "2026-12", "2026-12-10");
  assert.deepEqual(h.months, ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
  const food = h.rows.find((r) => r.category === "Food & drinks");
  assert.deepEqual([food.months, food.onTarget, food.net], [2, 1, -1000000]);
  assert.deepEqual(food.cells.map((c) => c.status).slice(3), ["over", "on-track", "on-track"]);
  const transport = h.rows.find((r) => r.category === "Transport");
  assert.deepEqual([transport.months, transport.onTarget, transport.net], [1, 1, 1000000]);
});

test("suggested targets average tracked months and round up", () => {
  assert.deepEqual(suggestedBudget(transactions, "2026-12", "VND"), {
    "Food & drinks": 4000000,
    Transport: 300000,
  });
  assert.deepEqual(suggestedBudget(transactions, "2026-10", "VND"), { "Food & drinks": 3000000 });
  assert.deepEqual(suggestedBudget([tx("2026-12-01", "Health", 10.2)], "2027-01", "USD"), { Health: 11 });
  assert.deepEqual(suggestedBudget([], "2026-12", "VND"), {});
  const floats = [tx("2026-10-01", "Food & drinks", 10.1), tx("2026-11-01", "Food & drinks", 10.1), tx("2026-12-01", "Food & drinks", 9.8)];
  assert.deepEqual(suggestedBudget(floats, "2027-01", "USD"), { "Food & drinks": 10 });
});
