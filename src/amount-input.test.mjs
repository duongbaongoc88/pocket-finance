import test from "node:test";
import assert from "node:assert/strict";
import { formatAmountInput, parseEntryAmount } from "./finance.mjs";

const type = (keys, currency = "VND") => {
  let text = "";
  for (const k of keys) text = formatAmountInput(text, text + k, text.length + 1, currency).text;
  return text;
};

test("whole numbers are grouped with commas while typing", () => {
  assert.equal(type("50000000"), "50,000,000");
  assert.equal(parseEntryAmount("50,000,000", "VND"), 50000000);
  assert.equal(type("-1500"), "-1,500");
  assert.equal(type("1234.5", "USD"), "1,234.5");
  assert.equal(type("1234.567", "USD"), "1,234.567");
});

test("the caret stays after the same digit", () => {
  assert.deepEqual(formatAmountInput("1,000", "15,000", 2), { text: "15,000", caret: 2 });
  assert.deepEqual(formatAmountInput("1,000", "1,00", 4), { text: "100", caret: 3 });
  assert.deepEqual(formatAmountInput("123,456", "12,456", 2), { text: "12,456", caret: 2 });
});

test("typed commas, dot thousands and other text are left for validation", () => {
  assert.deepEqual(formatAmountInput("12", "12,", 3, "EUR"), { text: "12,", caret: 3 });
  assert.equal(formatAmountInput("", "12,50", 5, "EUR").text, "12,50");
  assert.equal(formatAmountInput("", "1.500.000", 9, "VND").text, "1.500.000");
  assert.equal(formatAmountInput("", "12.5", 4, "VND").text, "12.5");
  assert.equal(formatAmountInput("", "abc", 3).text, "abc");
  assert.equal(formatAmountInput("", "", 0).text, "");
});

test("a typed decimal comma is kept so validation can reject it", () => {
  assert.equal(type("12,50", "EUR"), "12,50");
  assert.equal(parseEntryAmount(type("12,50", "EUR"), "EUR"), null);
  assert.equal(type("1,5", "VND"), "1,5");
  assert.equal(formatAmountInput("12,50", "1250", 2, "EUR").text, "1,250");
});

test("deleting next to a separator removes the neighbouring digit", () => {
  assert.deepEqual(formatAmountInput("1,234", "1234", 1, "VND", "forward"), { text: "134", caret: 1 });
  assert.deepEqual(formatAmountInput("1,234", "1234", 1, "VND", "backward"), { text: "234", caret: 0 });
  assert.deepEqual(formatAmountInput("12,345,678", "12345,678", 2, "VND", "forward"), { text: "1,245,678", caret: 3 });
  assert.deepEqual(formatAmountInput("1,234", "1,24", 3, "VND", "forward"), { text: "124", caret: 2 });
});
