import { monthsEnding } from "./trends.mjs";

const cents = (value) => Math.round(value * 100) / 100;
const daysIn = (month) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m, 0).getDate();
};

function spendingByMonth(transactions, months) {
  const sums = new Map(months.map((m) => [m, {}]));
  for (const t of transactions) {
    const row = sums.get(t.date.slice(0, 7));
    if (row && t.type === "expense") row[t.category] = (row[t.category] || 0) + t.amount;
  }
  return sums;
}

// Share of the month that has passed, or null when the month is not in progress.
export function monthPace(month, today) {
  if (today.slice(0, 7) !== month) return null;
  const day = Number(today.slice(8, 10)), days = daysIn(month);
  return { day, days, share: day / days };
}

export function budgetStatus(target, actual, pace) {
  if (!target) return "no-target";
  if (actual > target) return "over";
  if (pace && actual > target * pace.share) return "ahead";
  return "on-track";
}

export function budgetMonth(transactions, budget, month, categories, today) {
  const pace = monthPace(month, today);
  const spent = spendingByMonth(transactions, [month]).get(month);
  const names = [...new Set([...categories, ...Object.keys(budget), ...Object.keys(spent)])];
  const rows = names
    .map((category) => {
      const target = budget[category] || 0, actual = cents(spent[category] || 0);
      return {
        category,
        target,
        actual,
        difference: cents(target - actual),
        percent: target ? Math.round((actual / target) * 100) : null,
        status: budgetStatus(target, actual, pace),
      };
    })
    .filter((r) => r.target || r.actual);
  const order = { over: 0, ahead: 1, "on-track": 2, "no-target": 3 };
  rows.sort((a, b) => order[a.status] - order[b.status] || (b.percent ?? 0) - (a.percent ?? 0) || b.actual - a.actual);
  return { pace, rows };
}

// Months with a target for a category, ending at `month`. Only finished
// months count toward "on target" and the net difference.
export function budgetHistory(transactions, budgets, month, today, count = 6) {
  const months = monthsEnding(month, count);
  const spent = spendingByMonth(transactions, months);
  const current = today.slice(0, 7);
  const names = new Set(months.flatMap((m) => Object.keys(budgets[m] || {})));
  const rows = [...names].map((category) => {
    const cells = months.map((m) => {
      const target = budgets[m]?.[category] || 0, actual = cents(spent.get(m)[category] || 0);
      return {
        month: m,
        target,
        actual,
        finished: m < current,
        status: target ? (actual > target ? "over" : "on-track") : "no-target",
      };
    });
    const counted = cells.filter((c) => c.target && c.finished);
    return {
      category,
      cells,
      months: counted.length,
      onTarget: counted.filter((c) => c.status === "on-track").length,
      net: cents(counted.reduce((sum, c) => sum + c.target - c.actual, 0)),
    };
  });
  rows.sort((a, b) => a.category.localeCompare(b.category));
  return { months, rows };
}

// Average monthly spending per category over the months before `month`,
// counting only months from the first recorded transaction onward.
export function suggestedBudget(transactions, month, currency, count = 3) {
  const months = monthsEnding(month, count + 1).slice(0, count);
  const first = transactions.reduce((min, t) => (t.date < min ? t.date : min), "9999").slice(0, 7);
  const tracked = months.filter((m) => m >= first);
  if (!tracked.length) return {};
  const spent = spendingByMonth(transactions, tracked);
  const totals = {};
  for (const row of spent.values())
    for (const [category, amount] of Object.entries(row)) totals[category] = (totals[category] || 0) + amount;
  const step = currency === "VND" ? 1000 : 1;
  return Object.fromEntries(
    Object.entries(totals)
      .map(([category, total]) => [category, Math.ceil(cents(total / tracked.length) / step) * step])
      .filter(([, amount]) => amount > 0),
  );
}
