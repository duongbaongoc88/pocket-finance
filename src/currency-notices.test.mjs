import test from "node:test";
import assert from "node:assert/strict";
import { queueCurrencyNotice, currencyNoticeText } from "./currency-notices.mjs";

const notice = (id, currency) => ({ id, currency });

test("a new burst after a published single notice retains both actual changes", () => {
  for (const [previous, first, newest] of [["VND", "USD", "VND"], ["USD", "VND", "USD"]]) {
    let queue = [notice(1, previous)];
    queue = queueCurrencyNotice(queue, notice(2, first), [1]);
    queue = queueCurrencyNotice(queue, notice(3, newest), [1]);
    assert.deepEqual(queue, [notice(2, first), notice(3, newest)]);
    assert.equal(currencyNoticeText(queue), `Currency updated to ${first}, then ${newest}. Amounts were not converted.`);
  }
});

test("a published combined notice cannot become the next burst's first change", () => {
  let queue = [notice(1, "USD"), notice(3, "VND")];
  queue = queueCurrencyNotice(queue, notice(4, "EUR"), [1, 3]);
  queue = queueCurrencyNotice(queue, notice(5, "USD"), [1, 3]);
  assert.deepEqual(queue, [notice(4, "EUR"), notice(5, "USD")]);
  assert.equal(currencyNoticeText(queue), "Currency updated to EUR, then USD. Amounts were not converted.");
});

test("an idle burst retains its first change and only the newest subsequent change", () => {
  let queue = [];
  for (const [id, currency] of ["USD", "EUR", "VND", "USD", "VND"].entries()) {
    queue = queueCurrencyNotice(queue, notice(id, currency));
    assert.ok(queue.length <= 2);
  }
  assert.deepEqual(queue, [notice(0, "USD"), notice(4, "VND")]);
  assert.equal(currencyNoticeText(queue), "Currency updated to USD, then VND. Amounts were not converted.");
});

test("single and empty notices retain their approved wording", () => {
  assert.equal(currencyNoticeText([]), "");
  assert.equal(currencyNoticeText([notice(1, "VND")]), "Currency updated to VND. Amounts were not converted.");
});
