import { categoriesForType } from "./finance.mjs";

export const frequencies = { weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" };
export const RECURRING_MAX = 200;
const LAST_DATE = "2200-12-31";
const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Monthly and yearly rules keep their start day; short months use their last day.
export function occurrenceAfter(rule, date) {
  const [y, m, d] = date.split("-").map(Number);
  if (rule.frequency === "weekly") {
    const t = new Date(Date.UTC(y, m - 1, d + 7));
    return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  const day = Number(rule.start.slice(8));
  if (rule.frequency === "monthly") {
    const ny = m === 12 ? y + 1 : y,
      nm = m === 12 ? 1 : m + 1;
    return iso(ny, nm, Math.min(day, daysIn(ny, nm)));
  }
  const sm = Number(rule.start.slice(5, 7));
  return iso(y + 1, sm, Math.min(day, daysIn(y + 1, sm)));
}

export function nextOccurrence(rule, date) {
  const next = occurrenceAfter(rule, date);
  return next > LAST_DATE || (rule.end && next > rule.end) ? null : next;
}

export function dueDates(rule, today, limit = 60) {
  const dates = [];
  for (let d = rule.next; d && d <= today && dates.length < limit; d = nextOccurrence(rule, d))
    dates.push(d);
  return dates;
}

export function dueItems(ledger, today) {
  return (ledger.recurring || []).flatMap((rule) =>
    dueDates(rule, today).map((date) => ({ ruleId: rule.id, date })),
  );
}

function assertCategory(ledger, rule) {
  if (!categoriesForType(ledger, rule.type).includes(rule.category))
    throw new Error(
      `“${rule.category}” is no longer ${rule.type === "income" ? "an income" : "an expense"} category. Stop this recurring item and add it again with a current category.`,
    );
}

export function ruleFromTransaction(t, frequency, id = crypto.randomUUID()) {
  const rule = {
    id,
    description: t.description,
    type: t.type,
    amount: t.amount,
    category: t.category,
    note: t.note || "",
    frequency,
    start: t.date,
  };
  return { ...rule, next: nextOccurrence(rule, t.date) };
}

export function addRecurring(ledger, rule) {
  const rules = ledger.recurring || [];
  assertCategory(ledger, rule);
  if (rules.some((r) => r.id === rule.id))
    throw new Error("This recurring item already exists. Nothing was changed.");
  if (rules.length >= RECURRING_MAX)
    throw new Error(`You can have up to ${RECURRING_MAX} recurring items.`);
  return { ...ledger, recurring: [...rules, rule] };
}

// Apply reviewed occurrences in order. Each must still be the rule's next one,
// so another tab (or a repeated click) cannot add the same occurrence twice.
export function applyOccurrences(ledger, items, { skip = false, newId = () => crypto.randomUUID() } = {}) {
  const rules = new Map((ledger.recurring || []).map((r) => [r.id, r]));
  const posted = [];
  for (const { ruleId, date } of items) {
    const rule = rules.get(ruleId);
    if (!rule || rule.next !== date)
      throw new Error(
        "This recurring item was already handled or changed in another tab. Review the current list; nothing was changed.",
      );
    if (!skip) {
      assertCategory(ledger, rule);
      posted.push({
        id: newId(),
        date,
        type: rule.type,
        amount: rule.amount,
        description: rule.description,
        category: rule.category,
        note: rule.note,
      });
    }
    rules.set(ruleId, { ...rule, next: nextOccurrence(rule, date) });
  }
  return {
    ledger: {
      ...ledger,
      transactions: [...ledger.transactions, ...posted],
      recurring: (ledger.recurring || []).map((r) => rules.get(r.id)),
    },
    posted,
  };
}

export function undoOccurrences(current, before, after, posted) {
  const fail = () => {
    throw new Error(
      "Undo stopped because the recurring item or its transactions changed. Your newer data is unchanged.",
    );
  };
  const rules = current.recurring || [];
  for (const rule of after) if (!same(rules.find((r) => r.id === rule.id), rule)) fail();
  const ids = new Set(posted.map((t) => t.id));
  for (const t of posted) if (!same(current.transactions.find((x) => x.id === t.id), t)) fail();
  const restored = new Map(before.map((r) => [r.id, r]));
  return {
    ...current,
    transactions: current.transactions.filter((t) => !ids.has(t.id)),
    recurring: rules.map((r) => restored.get(r.id) || r),
  };
}

export function removeRecurring(ledger, reviewed) {
  const rules = ledger.recurring || [];
  if (!same(rules.find((r) => r.id === reviewed.id), reviewed))
    throw new Error(
      "This recurring item changed in another tab. Review the current list; nothing was changed.",
    );
  return { ...ledger, recurring: rules.filter((r) => r.id !== reviewed.id) };
}

export function restoreRecurring(ledger, rule, index) {
  const rules = ledger.recurring || [];
  if (rules.some((r) => r.id === rule.id)) return ledger;
  if (!categoriesForType(ledger, rule.type).includes(rule.category))
    throw new Error(
      "Undo stopped because this item's category was removed or changed. Your newer data is unchanged.",
    );
  const next = rules.slice();
  next.splice(Math.min(index, next.length), 0, rule);
  return { ...ledger, recurring: next };
}
