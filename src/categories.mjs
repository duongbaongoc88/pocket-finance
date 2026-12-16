import { categoryList, categoryType, categoriesForType } from "./finance.mjs";
const sameData = (a, b) => {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameData(a[key], b[key]));
};
export const categoryReplacements = (ledger, name) =>
  categoriesForType(ledger, categoryType(ledger, name)).filter(
    (c) => c !== name,
  );

// A category review covers its assignments and budgets, not just its name.
// Check this inside the storage transaction, including an identical restore.
export function assertCategoryReview(current, reviewed, currentEpoch, reviewedEpoch) {
  if (currentEpoch !== reviewedEpoch || !sameData(current, reviewed))
    throw new Error("The ledger changed since you opened this category review. Cancel and review the current transactions and budgets before trying again. Nothing was changed.");
}

export function undoCategoryRemoval(current, before, after, from, to) {
  const fail = () => { throw new Error("Undo stopped because the affected category, transactions or budgets changed. Your newer data is unchanged."); };
  if (current.currency !== after.currency || categoryList(current).includes(from) ||
      !categoryList(current).includes(to) || categoryType(current, to) !== categoryType(after, to)) fail();
  const moved = new Map(before.transactions.filter((t) => t.category === from).map((t) => [t.id, t]));
  for (const [id, original] of moved) {
    const row = current.transactions.find((t) => t.id === id);
    if (!sameData(row, { ...original, category: to })) fail();
  }
  const movedRules = new Map((before.recurring || []).filter((r) => r.category === from).map((r) => [r.id, r]));
  for (const [id, original] of movedRules) {
    const rule = (current.recurring || []).find((r) => r.id === id);
    if (!sameData(rule, { ...original, category: to })) fail();
  }
  const budgets = structuredClone(current.budgets);
  for (const [month, limits] of Object.entries(before.budgets)) {
    if (!Object.hasOwn(limits, from)) continue;
    for (const name of [from, to]) {
      if (Object.hasOwn(current.budgets[month] || {}, name) !== Object.hasOwn(after.budgets[month] || {}, name) ||
          current.budgets[month]?.[name] !== after.budgets[month]?.[name]) fail();
      if (Object.hasOwn(limits, name)) budgets[month][name] = limits[name];
      else delete budgets[month][name];
    }
  }
  const names = categoryList(current).slice();
  names.splice(Math.min(categoryList(before).indexOf(from), names.length), 0, from);
  const categoryTypes = { ...current.categoryTypes };
  if (Object.hasOwn(before.categoryTypes || {}, from)) categoryTypes[from] = before.categoryTypes[from];
  else delete categoryTypes[from];
  return {
    ...current,
    categories: names,
    categoryTypes,
    transactions: current.transactions.map((t) => moved.get(t.id) || t),
    budgets,
    ...(current.recurring
      ? { recurring: current.recurring.map((r) => movedRules.get(r.id) || r) }
      : {}),
  };
}
export function addCategory(ledger, name, type = "expense") {
  name = name.trim();
  if (Object.hasOwn(Object.prototype, name))
    throw new Error("Choose a different category name.");
  const names = categoryList(ledger);
  if (!name || name.length > 40)
    throw new Error("Use a category name from 1 to 40 characters.");
  if (names.some((c) => c.toLowerCase() === name.toLowerCase()))
    throw new Error("That category already exists.");
  if (names.length >= 100)
    throw new Error("You can have up to 100 categories.");
  return {
    ...ledger,
    categories: [...names, name],
    categoryTypes: { ...ledger.categoryTypes, [name]: type },
  };
}
export function changeCategory(
  ledger,
  oldName,
  newName,
  { remove = false } = {},
) {
  const names = categoryList(ledger);
  newName = newName.trim();
  if (Object.hasOwn(Object.prototype, newName))
    throw new Error("Choose a different category name.");
  if (oldName === "Other")
    throw new Error(
      "Other is the fallback category and cannot be renamed or removed.",
    );
  if (!names.includes(oldName))
    throw new Error("This category no longer exists.");
  if (remove && !names.includes(newName))
    throw new Error("Choose an existing replacement category.");
  if (remove && !categoryReplacements(ledger, oldName).includes(newName))
    throw new Error(
      "Choose a replacement with the same income/expense type, or Other.",
    );
  if (!newName || newName.length > 40)
    throw new Error("Use a category name from 1 to 40 characters.");
  if (
    !remove &&
    names.some(
      (c) => c !== oldName && c.toLowerCase() === newName.toLowerCase(),
    )
  )
    throw new Error("That category already exists.");
  const categoryTypes = { ...ledger.categoryTypes };
  delete categoryTypes[oldName];
  if (!remove) categoryTypes[newName] = categoryType(ledger, oldName);
  const budgets = structuredClone(ledger.budgets);
  for (const limits of Object.values(budgets))
    if (Object.hasOwn(limits, oldName)) {
      const old = limits[oldName];
      delete limits[oldName];
      limits[newName] = (limits[newName] || 0) + old;
    }
  return {
    ...ledger,
    categories: remove
      ? names.filter((c) => c !== oldName)
      : names.map((c) => (c === oldName ? newName : c)),
    categoryTypes,
    transactions: ledger.transactions.map((t) =>
      t.category === oldName ? { ...t, category: newName } : t,
    ),
    budgets,
    ...(ledger.recurring
      ? {
          recurring: ledger.recurring.map((r) =>
            r.category === oldName ? { ...r, category: newName } : r,
          ),
        }
      : {}),
  };
}
