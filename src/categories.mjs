import { categoryList, categoryType, categoriesForType } from "./finance.mjs";
export const categoryReplacements = (ledger, name) =>
  categoriesForType(ledger, categoryType(ledger, name)).filter(
    (c) => c !== name,
  );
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
  };
}
