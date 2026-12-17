import test from "node:test";
import assert from "node:assert/strict";
import {
  categories,
  expenseCategories,
  categoryType,
  categoriesForType,
  validateLedger,
  mapRows,
  transactionTitle,
} from "./finance.mjs";

test("Loan payment is a default expense category", () => {
  assert.ok(categories.includes("Loan payment"));
  assert.equal(categoryType({}, "Loan payment"), "expense");
  assert.ok(categoriesForType({}, "expense").includes("Loan payment"));
  assert.ok(!categoriesForType({}, "income").includes("Loan payment"));
  assert.deepEqual(expenseCategories, categoriesForType({}, "expense"));
});

test("transactions and recurring items may have no description", () => {
  const tx = { id: "a", date: "2026-12-01", type: "expense", amount: 5000000, description: "", category: "Loan payment", note: "" };
  const rule = { id: "r", description: "", type: "expense", amount: 5000000, category: "Loan payment", note: "", frequency: "monthly", start: "2026-12-01", next: "2027-01-01" };
  const ledger = validateLedger({ version: 1, currency: "VND", transactions: [tx], budgets: {}, recurring: [rule] });
  assert.equal(ledger.transactions[0].description, "");
  assert.equal(ledger.recurring[0].description, "");
  assert.equal(transactionTitle(tx), "Loan payment");
  assert.equal(transactionTitle({ ...tx, description: "Car loan" }), "Car loan");
  assert.throws(() => validateLedger({ version: 1, currency: "VND", transactions: [{ ...tx, description: undefined }], budgets: {} }));
});

test("CSV rows import without a description", () => {
  const { valid, invalid } = mapRows(
    [{ Date: "01/12/2026", Amount: "-50000", Memo: "" }, { Date: "02/12/2026", Amount: "-60000", Memo: "Coffee" }],
    { date: "Date", amount: "Amount" },
    { currency: "VND" },
  );
  assert.deepEqual(invalid, []);
  assert.deepEqual(valid.map((t) => t.description), ["", ""]);
  const withColumn = mapRows([{ Date: "01/12/2026", Amount: "-50000", Memo: "" }], { date: "Date", amount: "Amount", description: "Memo" }, { currency: "VND" });
  assert.equal(withColumn.valid.length, 1);
});

test("saved category lists gain Loan payment once", () => {
  const saved = ["Food & drinks", "Home & bills", "Rent", "Other", "Salary"];
  const migrated = validateLedger({ version: 1, currency: "VND", transactions: [], budgets: {}, categories: saved });
  assert.deepEqual(migrated.categories, ["Food & drinks", "Home & bills", "Loan payment", "Rent", "Other", "Salary"]);
  assert.equal(validateLedger(migrated).categories.length, 6);
  const deleted = { ...migrated, categories: migrated.categories.filter((c) => c !== "Loan payment") };
  assert.ok(!validateLedger(deleted).categories.includes("Loan payment"));
  const noHome = validateLedger({ version: 1, currency: "VND", transactions: [], budgets: {}, categories: ["Rent", "Other"] });
  assert.deepEqual(noHome.categories, ["Rent", "Loan payment", "Other"]);
  const custom = validateLedger({ version: 1, currency: "VND", transactions: [], budgets: {}, categories: ["loan payment", "Other"] });
  assert.deepEqual(custom.categories, ["loan payment", "Other"]);
  assert.equal(validateLedger({ version: 1, currency: "VND", transactions: [], budgets: {} }).categories, undefined);
});

test("Undo restores an undescribed transaction beside a different one", async () => {
  const { restoreDeletedTransaction } = await import("./ledger-actions.mjs");
  const base = { version: 1, currency: "VND", transactions: [], budgets: {} };
  const deleted = { id: "a", date: "2026-12-01", type: "expense", amount: 100000, description: "", category: "Transport", note: "" };
  const other = { ...deleted, id: "b", category: "Food & drinks" };
  const restored = restoreDeletedTransaction({ ...base, transactions: [other] }, deleted, new Set());
  assert.equal(restored.transactions.length, 2);
  const same = { ...deleted, id: "c" };
  assert.equal(restoreDeletedTransaction({ ...base, transactions: [same] }, deleted, new Set()).transactions.length, 1);
});

test("repeat imports match on bank reference without descriptions", async () => {
  const { deduplicate } = await import("./finance.mjs");
  const first = { id: "a", date: "2026-12-01", type: "expense", amount: 100000, description: "Grab ride", category: "Transport", reference: "TX-1" };
  const again = { ...first, id: "b", description: "" };
  assert.equal(deduplicate([again], [first]).skipped, 1);
  assert.equal(deduplicate([{ ...again, reference: "TX-2" }], [first]).skipped, 0);
  assert.equal(deduplicate([{ ...again, reference: undefined }], [{ ...first, reference: undefined }]).skipped, 0);
});

test("described charges sharing a reference stay distinct", async () => {
  const { deduplicate, withImportSource } = await import("./finance.mjs");
  const { restoreDeletedTransaction } = await import("./ledger-actions.mjs");
  const coffee = { id: "a", date: "2026-12-01", type: "expense", amount: 50000, description: "Coffee", category: "Food & drinks", reference: "POS" };
  assert.equal(deduplicate([{ ...coffee, id: "b", description: "Parking" }], [coffee]).skipped, 0);
  assert.equal(deduplicate([coffee], [{ ...coffee, id: "b", description: "" }]).skipped, 1);
  const deleted = withImportSource({ ...coffee, description: "", category: "Other" });
  const reimported = withImportSource({ ...deleted, id: "c", category: "Transport" });
  const ledger = { version: 1, currency: "VND", transactions: [reimported], budgets: {} };
  assert.equal(restoreDeletedTransaction(ledger, deleted, new Set()).transactions.length, 1);
});

test("a kept duplicate does not block a row the preview marked ready", async () => {
  const { deduplicate } = await import("./finance.mjs");
  const { appendImport } = await import("./ledger-actions.mjs");
  const existing = { id: "a", date: "2026-12-01", type: "expense", amount: 50000, description: "Coffee", category: "Food & drinks", reference: "POS" };
  const kept = { ...existing, id: "b", description: "" };
  const ready = { ...existing, id: "c", description: "Parking" };
  const preview = deduplicate([kept, ready], [existing]);
  assert.deepEqual(preview.duplicates.map((t) => t.id), ["b"]);
  const ledger = { version: 1, currency: "VND", transactions: [existing], budgets: {} };
  assert.equal(appendImport(ledger, [kept, ready], new Set(["b"])).transactions.length, 3);
});
