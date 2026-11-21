import {
  categoryList,
  duplicateKeys,
  sameImportedTransaction,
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
        (!originalIds.has(t.id) && sameImportedTransaction(t, deleted)),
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

export function appendImport(ledger, imported, duplicateOverrides = new Set()) {
  const seen = new Set(ledger.transactions.flatMap(duplicateKeys));
  for (const t of imported) {
    const keys = duplicateKeys(t);
    if (keys.some((key) => seen.has(key)) && !duplicateOverrides.has(t.id))
      throw new Error(
        "A matching transaction was added in another tab. Review the duplicate rows before importing; nothing was imported.",
      );
    keys.forEach((key) => seen.add(key));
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
