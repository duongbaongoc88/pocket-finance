import test from "node:test";
import assert from "node:assert/strict";
import { queueCurrencyNotice, currencyNoticeText } from "./currency-notices.mjs";

const notice = (id, currency, fromCurrency) => ({ id, currency, fromCurrency });

test("a new burst after a published single notice retains both actual changes", () => {
  for (const [previous, first, newest] of [["GBP", "USD", "VND"], ["EUR", "VND", "USD"]]) {
    let queue = [notice(1, previous)];
    queue = queueCurrencyNotice(queue, notice(2, first, previous), [1]);
    queue = queueCurrencyNotice(queue, notice(3, newest, first), [1]);
    assert.deepEqual(queue, [notice(2, first, previous), notice(3, newest, first)]);
    assert.equal(currencyNoticeText(queue), `Currency updated to ${first}, then ${newest}. Amounts were not converted.`);
  }
});

test("a published combined notice cannot become the next burst's first change", () => {
  let queue = [notice(1, "USD"), notice(3, "VND")];
  queue = queueCurrencyNotice(queue, notice(4, "EUR", "VND"), [1, 3]);
  queue = queueCurrencyNotice(queue, notice(5, "USD", "EUR"), [1, 3]);
  assert.deepEqual(queue, [notice(4, "EUR", "VND"), notice(5, "USD", "EUR")]);
  assert.equal(currencyNoticeText(queue), "Currency updated to EUR, then USD. Amounts were not converted.");
});

test("an idle burst retains its first change and only the newest subsequent change", () => {
  let queue = [], from = "GBP";
  for (const [id, currency] of ["USD", "EUR", "VND", "USD", "VND"].entries()) {
    queue = queueCurrencyNotice(queue, notice(id, currency, from));
    from = currency;
    assert.ok(queue.length <= 2);
  }
  assert.deepEqual(queue, [notice(0, "USD", "GBP"), notice(4, "VND", "USD")]);
  assert.equal(currencyNoticeText(queue), "Currency updated to USD, then VND. Amounts were not converted.");
});

test("single and empty notices retain their approved wording", () => {
  assert.equal(currencyNoticeText([]), "");
  assert.equal(currencyNoticeText([notice(1, "VND", "USD")]), "Currency updated to VND. Amounts were not converted.");
});

test("matching first and final changes name the active currency only once", () => {
  for (const [start, changes] of [
    ["VND", ["USD", "EUR", "USD"]],
    ["VND", ["USD", "VND", "USD"]],
    ["VND", ["USD", "EUR", "VND", "USD"]],
    ["USD", ["VND", "EUR", "VND"]],
  ]) {
    let queue = [], from = start;
    for (const [id, currency] of changes.entries()) {
      queue = queueCurrencyNotice(queue, notice(id, currency, from));
      from = currency;
    }
    assert.equal(currencyNoticeText(queue), `Currency updated to ${changes.at(-1)}. Amounts were not converted.`);
    assert.equal(queue[0].fromCurrency, start);
    assert.ok(queue.length <= 2);
  }
});

test("a burst returning to its original currency consistently says it is still active", () => {
  for (const [start, changes] of [
    ["VND", ["USD", "VND"]],
    ["USD", ["VND", "USD"]],
    ["VND", ["USD", "EUR", "VND"]],
  ]) {
    let queue = [], from = start;
    for (const [id, currency] of changes.entries()) {
      queue = queueCurrencyNotice(queue, notice(id, currency, from));
      from = currency;
    }
    assert.equal(currencyNoticeText(queue), `Currency is still ${start}. Amounts were not converted.`);
  }
});

test("a recent published burst cannot supply the next burst's original currency", () => {
  let queue = [notice(1, "EUR", "USD"), notice(2, "VND", "EUR")];
  queue = queueCurrencyNotice(queue, notice(3, "USD", "VND"), [1, 2]);
  queue = queueCurrencyNotice(queue, notice(4, "EUR", "USD"), [1, 2]);
  queue = queueCurrencyNotice(queue, notice(5, "USD", "EUR"), [1, 2]);
  assert.equal(currencyNoticeText(queue), "Currency updated to USD. Amounts were not converted.");
  assert.equal(queue[0].fromCurrency, "VND");
});
