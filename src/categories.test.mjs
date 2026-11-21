import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyLedger,
  validateLedger,
  categoriesForType,
  parseEntryAmount,
} from "./finance.mjs";
import { addCategory, changeCategory } from "./categories.mjs";
test("custom categories retain type through backup validation and renaming", () => {
  let ledger = addCategory(emptyLedger(), "Bonus", "income");
  ledger = validateLedger(changeCategory(ledger, "Bonus", "Quarterly bonus"));
  assert.ok(categoriesForType(ledger, "income").includes("Quarterly bonus"));
  assert.ok(!categoriesForType(ledger, "expense").includes("Quarterly bonus"));
  assert.throws(() => addCategory(ledger, "quarterly BONUS"), /already/);
});
test("removing or renaming categories moves transactions and combines budgets without losing amounts", () => {
  let ledger = addCategory(emptyLedger(), "Coffee");
  ledger.transactions = [
    {
      id: "a",
      date: "2026-11-21",
      type: "expense",
      amount: 100,
      description: "Coffee",
      category: "Coffee",
      note: "",
    },
  ];
  ledger.budgets = { "2026-11": { Coffee: 200, Other: 50 } };
  ledger = changeCategory(ledger, "Coffee", "Cafés");
  assert.equal(ledger.transactions[0].category, "Cafés");
  ledger = validateLedger(
    changeCategory(ledger, "Cafés", "Other", { remove: true }),
  );
  assert.equal(ledger.transactions[0].amount, 100);
  assert.equal(ledger.transactions[0].category, "Other");
  assert.equal(ledger.budgets["2026-11"].Other, 250);
  assert.throws(() => changeCategory(ledger, "Other", "Misc"), /fallback/);
});
test("manual amounts accept Vietnamese or English grouping without guessing decimal commas", () => {
  assert.equal(parseEntryAmount("1.500.000", "VND"), 1500000);
  assert.equal(parseEntryAmount("1,500,000", "VND"), 1500000);
  assert.equal(parseEntryAmount("1,234.56", "USD"), 1234.56);
  assert.equal(parseEntryAmount("1,50", "EUR"), null);
});
