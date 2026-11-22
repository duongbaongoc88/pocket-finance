import test from "node:test";
import assert from "node:assert/strict";
import { budgetLimitError, budgetLimitMax, parseEntryAmount, money } from "./finance.mjs";

test("decimal-currency budgets reject cent-unsafe inputs before formatting", () => {
  for (const currency of ["USD", "EUR", "GBP"]) {
    assert.match(budgetLimitError("99999999999999.99", currency), /Enter a limit from 0 to/);
    assert.match(budgetLimitError("99,999,999,999,999.99", currency), /Enter a limit from 0 to/);
    assert.notEqual(budgetLimitError("1000000000000", currency), "");
    assert.equal(budgetLimitError("999,999,999,999.99", currency), "");
    const n = parseEntryAmount("999,999,999,999.99", currency);
    assert.equal(n, budgetLimitMax(currency));
    assert.match(money(n, currency), /999,999,999,999\.99/);
    assert.equal(parseEntryAmount(money(n, currency), currency), n);
  }
});

test("budget range retains blank removal, zero, ordinary amounts and whole VND", () => {
  for (const currency of ["USD", "VND"]) {
    for (const value of ["", " ", "0", "60,000"])
      assert.equal(budgetLimitError(value, currency), "");
    for (const value of ["-1", "invalid", "Infinity"])
      assert.notEqual(budgetLimitError(value, currency), "");
  }
  assert.equal(budgetLimitError("1.000.000", "VND"), "");
  assert.equal(budgetLimitError("1,000,000,000,000,000", "VND"), "");
  assert.equal(budgetLimitError("1.50", "VND"), "Use whole đồng amounts.");
});
