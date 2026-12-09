import test from "node:test";
import assert from "node:assert/strict";
import { emptyLedger, categoryList, readCSV, decodeCSV, guessMapping, mapRows, entryAmountError, parseCSVAmount, validateLedger } from "./finance.mjs";
import { assertCategoryReview, changeCategory, undoCategoryRemoval } from "./categories.mjs";
import { mergeState, resetLedgerEpochs, categoryMoves } from "./storage.mjs";

const row = (id, category, amount = 10) => ({ id, category, amount, date: "2026-12-09", type: "expense", description: id, note: "" });
const fixture = () => ({ ...emptyLedger(), categories: categoryList(emptyLedger()), categoryTypes: {},
  transactions: [row("food", "Food & drinks"), row("shopping", "Shopping")],
  budgets: { "2026-12": { "Food & drinks": 4000000, Shopping: 2000000, Other: 100 }, "2027-01": { "Food & drinks": 300 } } });

test("category review refuses restored identity even when all ledger contents are identical", () => {
  const original = fixture();
  assert.doesNotThrow(() => assertCategoryReview(original, structuredClone(original), "a", "a"));
  assert.throws(() => assertCategoryReview(original, original, "b", "a"), /Cancel and review/);
  for (const changed of [
    { ...original, transactions: [row("restored food", "Food & drinks", 125000)] },
    { ...original, budgets: { "2026-12": { "Food & drinks": 1 } } },
  ]) assert.throws(() => assertCategoryReview(changed, original, "a", "a"), /Nothing was changed/);
});

test("category merge Undo restores only original assignments and affected budget slots", () => {
  const before = fixture(), after = changeCategory(before, "Food & drinks", "Shopping", { remove: true });
  const current = { ...after, transactions: [...after.transactions, row("new shopping", "Shopping")],
    budgets: { ...after.budgets, "2026-12": { ...after.budgets["2026-12"], Other: 99 } } };
  const undone = validateLedger(undoCategoryRemoval(current, before, after, "Food & drinks", "Shopping"));
  assert.deepEqual(undone.transactions, [...before.transactions, row("new shopping", "Shopping")]);
  assert.deepEqual(undone.budgets, { ...before.budgets, "2026-12": { ...before.budgets["2026-12"], Other: 99 } });
  assert.deepEqual(undone.categories, before.categories);
  assert.deepEqual(current.transactions, [...after.transactions, row("new shopping", "Shopping")]);
});

test("category merge Undo refuses edited or missing affected rows, changed budgets and reused category names atomically", () => {
  const before = fixture(), after = changeCategory(before, "Food & drinks", "Shopping", { remove: true });
  for (const current of [
    { ...after, transactions: after.transactions.filter((t) => t.id !== "food") },
    { ...after, transactions: after.transactions.map((t) => t.id === "food" ? { ...t, note: "new note" } : t) },
    { ...after, budgets: { "2026-12": { Shopping: 1 } } },
    { ...after, categories: [...after.categories, "Food & drinks"] },
  ]) {
    const untouched = structuredClone(current);
    assert.throws(() => undoCategoryRemoval(current, before, after, "Food & drinks", "Shopping"), /newer data is unchanged/);
    assert.deepEqual(current, untouched);
  }
});

test("Undo restores category-move history only while the reviewed history is still current", () => {
  const initial = resetLedgerEpochs({ mode: "personal", personal: fixture(), demo: emptyLedger() });
  const merged = mergeState(initial, { ...initial, personal: changeCategory(initial.personal, "Food & drinks", "Shopping", { remove: true }) }, initial,
    { categoryMove: { from: "Food & drinks", to: "Shopping" } });
  const options = { categoryUndo: { mode: "personal", expectedMoves: categoryMoves(merged, "personal"), previousMoves: [] } };
  const next = { ...merged, personal: undoCategoryRemoval(merged.personal, initial.personal, merged.personal, "Food & drinks", "Shopping") };
  const undone = mergeState(merged, next, merged, options);
  assert.deepEqual(undone.categoryMoves.personal, []);
  assert.deepEqual(undone.personal.categories, initial.personal.categories);
  assert.deepEqual(undone.personal.categoryTypes, initial.personal.categoryTypes);
  assert.throws(() => mergeState(merged, next, { ...merged, categoryMoves: { ...merged.categoryMoves, personal: [] } }, options));
});

test("EUR statement number format is explicit and never relaxes USD dot-thousands rejection", () => {
  const source = readCSV('Date;Description;Amount\n2026-12-09;Café;-12,50\n2026-12-10;Pay;150,25');
  const mapping = guessMapping(source.headers);
  assert.equal(mapRows(source.rows, mapping, { currency: "EUR" }).valid.length, 0);
  const result = mapRows(source.rows, mapping, { currency: "EUR", numberFormat: "comma" });
  assert.deepEqual(result.invalid, []);
  assert.deepEqual(result.valid.map((t) => [t.amount, t.type]), [[12.5, "expense"], [150.25, "income"]]);
  assert.equal(parseCSVAmount("(1.234,56)", "EUR", "comma"), -1234.56);
  assert.equal(parseCSVAmount("1.234.567", "USD", "comma"), null);
  assert.equal(parseCSVAmount("12,50", "USD", "comma"), null);
  assert.equal(parseCSVAmount("150.25", "EUR", "dot"), 150.25);
  assert.equal(parseCSVAmount("1.23,45", "EUR", "comma"), null);
});

test("Windows-1252 option keeps accented descriptions and euro signs without UTF-8 replacement", () => {
  const bytes = Uint8Array.from([...Buffer.from('Date;Description;Amount\n2026-12-09;Caf'), 0xe9, ...Buffer.from(';12,50 '), 0x80]);
  assert.throws(() => decodeCSV(bytes.buffer), /Choose its encoding.*Windows-1252/);
  const decoded = decodeCSV(bytes.buffer, "windows-1252");
  assert.match(decoded.text, /Café;12,50 €/);
  const source = readCSV(decoded.text);
  assert.equal(mapRows(source.rows, guessMapping(source.headers), { currency: "EUR", numberFormat: "comma" }).valid[0].description, "Café");
});

test("Vietnamese debit and credit aliases auto-map through preambles and preserve row direction", () => {
  const source = readCSV("Statement\nNgày giao dịch;Mô tả;Số tiền ghi nợ;Số tiền ghi có\n09/12/2026;Coffee;60.000;\n10/12/2026;Salary;;150.000");
  const mapping = guessMapping(source.headers);
  assert.equal(mapping.debit, "Số tiền ghi nợ");
  assert.equal(mapping.credit, "Số tiền ghi có");
  const result = mapRows(source.rows, mapping, { currency: "VND", dayFirst: true, headerRow: source.headerRow });
  assert.deepEqual(result.invalid, []);
  assert.deepEqual(result.valid.map((t) => [t.amount, t.type]), [[60000, "expense"], [150000, "income"]]);
});

test("CSV failures and amount errors give specific plain-language guidance", () => {
  assert.throws(() => readCSV("\uFEFF  \n"), /This file is empty/);
  assert.throws(() => readCSV("not a table"), /Use a CSV with date, description/);
  assert.match(entryAmountError("12,50", "USD"), /Use a dot for decimals.*12.50/);
  assert.match(entryAmountError("1,234.567", "USD"), /Use at most 2 decimal places/);
});
