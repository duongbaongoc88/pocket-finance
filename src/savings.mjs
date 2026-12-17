import { monthlyTrend, monthsEnding, trendSummary } from "./trends.mjs";

export const MAX_FUNDS = 8;
export const defaultSavingsPlan = () => ({
  funds: [
    { id: "emergency", name: "Emergency fund", percent: 50 },
    { id: "investing", name: "Re-investment", percent: 30 },
    { id: "travel", name: "Travel", percent: 20 },
  ],
  emergencyFund: "emergency",
  emergencyMonths: 6,
});
export const savingsPlanOf = (ledger) => ledger.savingsPlan || defaultSavingsPlan();

// Returns field messages; an empty object means the plan can be saved.
export function savingsPlanErrors(plan) {
  const errors = {};
  const names = new Map();
  plan.funds.forEach((f, i) => {
    const name = String(f.name ?? "").trim();
    if (!name) errors[`name-${i}`] = "Enter a fund name.";
    else if (name.length > 40) errors[`name-${i}`] = "Use 40 characters or fewer.";
    else if (names.has(name.toLowerCase())) errors[`name-${i}`] = "Use a different name for each fund.";
    names.set(name.toLowerCase(), i);
    const raw = String(f.percent ?? "").trim();
    if (!/^\d{1,3}$/.test(raw) || Number(raw) > 100)
      errors[`percent-${i}`] = "Enter a whole number from 0 to 100.";
  });
  const total = plan.funds.reduce((sum, f) => sum + (Number(f.percent) || 0), 0);
  if (!plan.funds.length) errors.total = "Add at least one fund.";
  else if (!Object.keys(errors).length && total !== 100)
    errors.total = `Shares add up to ${total}%. Make them add up to 100%.`;
  return errors;
}

export function validateSavingsPlan(plan) {
  if (
    !plan ||
    typeof plan !== "object" ||
    !Array.isArray(plan.funds) ||
    plan.funds.length < 1 ||
    plan.funds.length > MAX_FUNDS ||
    !Number.isInteger(plan.emergencyMonths) ||
    plan.emergencyMonths < 1 ||
    plan.emergencyMonths > 24
  )
    throw new Error("The backup contains an invalid savings plan.");
  const ids = new Set(), names = new Set();
  const funds = plan.funds.map((f) => {
    if (
      !f ||
      typeof f.id !== "string" ||
      !f.id ||
      f.id.length > 64 ||
      ids.has(f.id) ||
      typeof f.name !== "string" ||
      !f.name.trim() ||
      f.name !== f.name.trim() ||
      f.name.length > 40 ||
      names.has(f.name.toLowerCase()) ||
      !Number.isInteger(f.percent) ||
      f.percent < 0 ||
      f.percent > 100
    )
      throw new Error("The backup contains an invalid savings fund.");
    ids.add(f.id);
    names.add(f.name.toLowerCase());
    return { id: f.id, name: f.name, percent: f.percent };
  });
  if (funds.reduce((sum, f) => sum + f.percent, 0) !== 100)
    throw new Error("The backup contains a savings plan that does not add up to 100%.");
  if (plan.emergencyFund !== null && !ids.has(plan.emergencyFund))
    throw new Error("The backup contains an invalid emergency fund.");
  return { funds, emergencyFund: plan.emergencyFund, emergencyMonths: plan.emergencyMonths };
}

// Largest-remainder split in the currency's smallest unit, so shares add up
// exactly to the amount.
export function splitAmount(amount, funds, currency = "VND") {
  const unit = currency === "VND" ? 1 : 100;
  const total = Math.round(Math.max(amount, 0) * unit);
  const raw = funds.map((f) => (total * f.percent) / 100);
  const parts = raw.map(Math.floor);
  let left = total - parts.reduce((a, b) => a + b, 0);
  raw
    .map((r, i) => [r - parts[i], i])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .forEach(([, i]) => {
      if (left > 0) {
        parts[i]++;
        left--;
      }
    });
  return parts.map((p) => p / unit);
}

const round = (value, currency) =>
  currency === "VND" ? Math.round(value) : Math.round(value * 100) / 100;

export function savingsSummary(transactions, month, plan, currency = "VND") {
  let thisMonth = 0, soFar = 0;
  for (const t of transactions) {
    const key = t.date.slice(0, 7);
    if (key > month) continue;
    const signed = t.type === "income" ? t.amount : -t.amount;
    soFar += signed;
    if (key === month) thisMonth += signed;
  }
  thisMonth = round(thisMonth, currency);
  soFar = round(soFar, currency);
  const averageSpending = trendSummary(monthlyTrend(transactions, monthsEnding(month, 6))).averageSpending;
  const target = round(averageSpending * plan.emergencyMonths, currency);
  const monthParts = splitAmount(thisMonth, plan.funds, currency),
    totalParts = splitAmount(soFar, plan.funds, currency);
  return {
    thisMonth,
    soFar,
    averageSpending,
    funds: plan.funds.map((f, i) => ({
      ...f,
      thisMonth: monthParts[i],
      soFar: totalParts[i],
      ...(f.id === plan.emergencyFund ? { target } : {}),
    })),
  };
}
