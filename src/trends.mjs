const cents = (value) => Math.round(value * 100) / 100;

export function monthsEnding(end, count) {
  const [year, month] = end.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(year, month - count + i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
}

export function monthlyTrend(transactions, months) {
  const rows = new Map(
    months.map((month) => [month, { month, income: 0, spending: 0, count: 0 }]),
  );
  for (const t of transactions) {
    const row = rows.get(t.date.slice(0, 7));
    if (!row) continue;
    row.count += 1;
    if (t.type === "income") row.income += t.amount;
    else if (t.type === "expense") row.spending += t.amount;
  }
  return months.map((month) => {
    const row = rows.get(month);
    const income = cents(row.income),
      spending = cents(row.spending);
    return { month, income, spending, balance: cents(income - spending), count: row.count };
  });
}

// Months before the first recorded transaction in the window are not tracked
// yet, so they do not dilute averages.
export const trackedRows = (rows) => {
  const first = rows.findIndex((row) => row.count > 0);
  return first < 0 ? [] : rows.slice(first);
};

export function trendSummary(rows) {
  const tracked = trackedRows(rows);
  const income = cents(tracked.reduce((sum, row) => sum + row.income, 0)),
    spending = cents(tracked.reduce((sum, row) => sum + row.spending, 0)),
    months = tracked.length;
  return {
    months,
    income,
    spending,
    saved: cents(income - spending),
    averageIncome: months ? cents(income / months) : 0,
    averageSpending: months ? cents(spending / months) : 0,
    rate: income ? Math.round(((income - spending) / income) * 100) : null,
  };
}

export function categoryComparison(transactions, month, previousMonths) {
  const previous = new Set(previousMonths),
    current = {},
    earlier = {};
  let firstTracked = null;
  for (const t of transactions) {
    const key = t.date.slice(0, 7);
    if (previous.has(key) && (!firstTracked || key < firstTracked)) firstTracked = key;
    if (t.type !== "expense") continue;
    if (key === month) current[t.category] = (current[t.category] || 0) + t.amount;
    else if (previous.has(key))
      earlier[t.category] = (earlier[t.category] || 0) + t.amount;
  }
  const baseline = firstTracked
    ? previousMonths.filter((m) => m >= firstTracked).length
    : 0;
  const names = new Set([...Object.keys(current), ...Object.keys(earlier)]);
  return {
    baselineMonths: baseline,
    rows: [...names]
      .map((category) => {
        const now = cents(current[category] || 0),
          exactAverage = baseline ? (earlier[category] || 0) / baseline : null,
          average = exactAverage === null ? null : cents(exactAverage);
        return {
          category,
          current: now,
          average,
          change: average === null ? null : cents(now - average),
          percent: average ? Math.round(((now - exactAverage) / exactAverage) * 100) : null,
        };
      })
      .sort(
        (a, b) =>
          b.current - a.current ||
          (b.average || 0) - (a.average || 0) ||
          a.category.localeCompare(b.category),
      ),
  };
}
