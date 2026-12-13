import test from "node:test";
import assert from "node:assert/strict";
import {
  monthsEnding,
  monthlyTrend,
  trendSummary,
  categoryComparison,
} from "./trends.mjs";

const tx = (date, type, amount, category = type === "income" ? "Salary" : "Food & drinks") => ({
  id: `${date}-${type}-${amount}-${category}`,
  date,
  type,
  amount,
  category,
  description: "",
  note: "",
});

test("monthsEnding returns ascending months across year boundaries", () => {
  assert.deepEqual(monthsEnding("2026-02", 4), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.deepEqual(monthsEnding("2026-12", 1), ["2026-12"]);
  assert.equal(monthsEnding("2026-06", 12)[0], "2025-07");
});

test("monthlyTrend totals each month and ignores months outside the window", () => {
  const rows = monthlyTrend(
    [
      tx("2026-01-05", "income", 1000),
      tx("2026-01-09", "expense", 250.1),
      tx("2026-01-10", "expense", 0.2),
      tx("2026-03-01", "expense", 40),
      tx("2025-12-31", "expense", 999),
      tx("2026-04-01", "income", 999),
    ],
    ["2026-01", "2026-02", "2026-03"],
  );
  assert.deepEqual(rows, [
    { month: "2026-01", income: 1000, spending: 250.3, balance: 749.7, count: 3 },
    { month: "2026-02", income: 0, spending: 0, balance: 0, count: 0 },
    { month: "2026-03", income: 0, spending: 40, balance: -40, count: 1 },
  ]);
});

test("trendSummary averages only from the first tracked month", () => {
  const rows = monthlyTrend(
    [
      tx("2026-03-02", "income", 3000),
      tx("2026-03-03", "expense", 1200),
      tx("2026-05-03", "expense", 600),
    ],
    monthsEnding("2026-05", 6),
  );
  assert.deepEqual(trendSummary(rows), {
    months: 3,
    income: 3000,
    spending: 1800,
    saved: 1200,
    averageIncome: 1000,
    averageSpending: 600,
    rate: 40,
  });
  assert.deepEqual(trendSummary(monthlyTrend([], monthsEnding("2026-05", 6))), {
    months: 0,
    income: 0,
    spending: 0,
    saved: 0,
    averageIncome: 0,
    averageSpending: 0,
    rate: null,
  });
});

test("categoryComparison compares the month with the tracked average", () => {
  const { baselineMonths, rows } = categoryComparison(
    [
      tx("2026-02-01", "income", 5000),
      tx("2026-02-02", "expense", 300, "Transport"),
      tx("2026-03-02", "expense", 100, "Transport"),
      tx("2026-03-04", "expense", 90, "Health"),
      tx("2026-04-02", "expense", 400, "Transport"),
      tx("2026-04-03", "expense", 50, "Shopping"),
      tx("2026-04-04", "income", 9000),
    ],
    "2026-04",
    ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03"],
  );
  assert.equal(baselineMonths, 2);
  assert.deepEqual(rows, [
    { category: "Transport", current: 400, average: 200, change: 200, percent: 100 },
    { category: "Shopping", current: 50, average: 0, change: 50, percent: null },
    { category: "Health", current: 0, average: 45, change: -45, percent: -100 },
  ]);
});

test("categoryComparison has no baseline without earlier activity", () => {
  const { baselineMonths, rows } = categoryComparison(
    [tx("2026-04-02", "expense", 400, "Transport")],
    "2026-04",
    ["2026-02", "2026-03"],
  );
  assert.equal(baselineMonths, 0);
  assert.deepEqual(rows, [
    { category: "Transport", current: 400, average: null, change: null, percent: null },
  ]);
});

test("categoryComparison percentages use the unrounded average", () => {
  const { rows } = categoryComparison(
    [
      tx("2026-01-05", "expense", 1, "Transport"),
      tx("2026-04-02", "expense", 0.5, "Transport"),
    ],
    "2026-04",
    ["2026-01", "2026-02", "2026-03"],
  );
  assert.deepEqual(rows, [
    { category: "Transport", current: 0.5, average: 0.33, change: 0.17, percent: 50 },
  ]);
});
