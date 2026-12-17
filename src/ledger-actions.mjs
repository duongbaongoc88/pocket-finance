import {
  categoryList,
  duplicateKeys,
  matchKeys,
  sameImportedTransaction,
  categoriesForType,
} from "./finance.mjs";

// Run against the latest ledger while holding the shared storage lock.
export function restoreDeletedTransaction(
  ledger,
  deleted,
  originalIds,
  categoryMoves = [],
) {
  if (
    ledger.transactions.some(
      (t) =>
        t.id === deleted.id ||
        (!originalIds.has(t.id) &&
          sameImportedTransaction(t, deleted) &&
          (deleted.description ||
            (deleted.importSource && t.importSource) ||
            t.category === deleted.category)),
    )
  )
    return ledger;
  const category = categoryMoves.reduce(
    (current, move) => (current === move.from ? move.to : current),
    deleted.category,
  );
  if (!categoryList(ledger).includes(category))
    throw new Error(
      "Undo stopped because this transaction’s category was removed. Your ledger is unchanged.",
    );
  return {
    ...ledger,
    transactions: [...ledger.transactions, { ...deleted, category }],
  };
}

const contents = (t) =>
  JSON.stringify([
    t.date,
    t.type,
    t.amount,
    t.description,
    t.category,
    t.note || "",
    t.reference || "",
  ]);

export function assertTransactionCurrency(ledger, enteredCurrency) {
  if (enteredCurrency !== ledger.currency)
    throw new Error(
      `The ledger currency changed to ${ledger.currency} in another tab. Review the amount before saving; your draft is kept.`,
    );
}

export function assertNewTransactionReview(currentEpoch, reviewedEpoch) {
  if (currentEpoch !== reviewedEpoch)
    throw new Error("The ledger was restored or reset in another tab. Review and confirm this draft before adding it to the current ledger; your draft is kept.");
}

// Append only after review of the current ledger identity under the write lock.
// Never merge a cached ledger or reinterpret its currency.
export function appendNewTransaction(ledger, transaction, enteredCurrency) {
  assertTransactionCurrency(ledger, enteredCurrency);
  if (!categoriesForType(ledger, transaction.type).includes(transaction.category))
    throw new Error(
      "This category is no longer available. Choose a current category; your draft is kept.",
    );
  if (ledger.transactions.some((t) => t.id === transaction.id))
    throw new Error(
      "This transaction was already added. Close this form to review the current ledger; nothing was changed.",
    );
  return { ...ledger, transactions: [...ledger.transactions, transaction] };
}

export function removeReviewedTransaction(ledger, reviewed) {
  const current = ledger.transactions.find((t) => t.id === reviewed.id);
  if (!current)
    throw new Error(
      "This transaction no longer exists. It was deleted or the ledger was replaced in another tab. Nothing was deleted.",
    );
  if (JSON.stringify(current) !== JSON.stringify(reviewed))
    throw new Error(
      "This transaction changed in another tab. Reopen it before deleting.",
    );
  return {
    ...ledger,
    transactions: ledger.transactions.filter((t) => t.id !== reviewed.id),
  };
}

export function replaceReviewedTransaction(ledger, reviewed, replacement) {
  const current = ledger.transactions.find((t) => t.id === reviewed.id);
  if (!current || JSON.stringify(current) !== JSON.stringify(reviewed))
    throw new Error(
      "This transaction changed or was deleted in another tab. Your draft is kept; copy your changes before reopening the current transaction.",
    );
  return {
    ...ledger,
    transactions: ledger.transactions.map((t) => t.id === reviewed.id ? replacement : t),
  };
}

export function appendImport(ledger, imported, duplicateOverrides = new Set()) {
  const seen = new Set(ledger.transactions.flatMap(duplicateKeys));
  for (const t of imported) {
    // Mirror the preview (deduplicate): kept duplicates are not compared against.
    if (duplicateOverrides.has(t.id)) continue;
    if (matchKeys(t).some((key) => seen.has(key)))
      throw new Error(
        "A matching transaction was added in another tab. Review the duplicate rows before importing; nothing was imported.",
      );
    duplicateKeys(t).forEach((key) => seen.add(key));
  }
  return { ...ledger, transactions: [...ledger.transactions, ...imported] };
}

export function undoImport(ledger, imported) {
  const originals = new Map(imported.map((t) => [t.id, t]));
  for (const current of ledger.transactions) {
    const original = originals.get(current.id);
    if (original && contents(original) !== contents(current))
      throw new Error(
        "An imported transaction was edited after import. Undo stopped to keep those edits; no transactions were removed.",
      );
  }
  return {
    ...ledger,
    transactions: ledger.transactions.filter((t) => !originals.has(t.id)),
  };
}

// Check inside the shared write lock: the storage event updating an open CSV
// review may not have arrived when its Import button is activated.
export function appendConfirmedImport(
  ledger,
  imported,
  reviewedCurrency,
  duplicateOverrides = new Set(),
  currencyReview = null,
) {
  if (reviewedCurrency !== ledger.currency ||
      (currencyReview && currencyReview.reviewed !== currencyReview.current))
    throw new Error(
      "The ledger currency changed. Confirm the statement currency again before importing; nothing was imported.",
    );
  return appendImport(ledger, imported, duplicateOverrides);
}
