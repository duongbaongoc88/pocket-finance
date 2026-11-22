import test from "node:test";
import assert from "node:assert/strict";
import {
  readCSV,
  decodeCSV,
  guessMapping,
  mapRows,
  deduplicate,
  validateLedger,
  emptyLedger,
  toCSV,
  withImportSource,
} from "./finance.mjs";
import { importCurrencies, dateWarnings, dateOrderError } from "./csv.mjs";
test("bank reference aliases preserve identity across differently headed imports", () => {
  const statement = (header, reference = "NOV-02") => {
    const source = readCSV(
      `Date,Description,Amount,${header}\n2026-11-02,Groceries,-20,${reference}`,
    );
    return mapRows(source.rows, guessMapping(source.headers), { currency: "USD" });
  };
  const canonical = statement("Reference");
  assert.equal(canonical.invalid.length, 0);
  for (const header of [
    "Bank reference",
    " Bank   Reference ",
    "BANK REFERENCE",
    "Bank_reference",
    "Bank-reference",
    "Bank Reference Number",
    "Bank Ref",
    "Bank Ref No.",
    "Ref #",
    "Ref. No.",
    "Transaction Reference",
    "Số tham chiếu",
    "Số tham chiếu".normalize("NFD"),
    "SỐ THAM CHIẾU",
    "So_tham_chieu",
    " Số   tham chiếu ",
    "Mã tham chiếu",
    "Mã giao dịch",
    "Số giao dịch",
    "Ma GD",
  ]) {
    const first = statement(header);
    assert.equal(first.invalid.length, 0, header);
    assert.equal(first.valid[0].reference, "NOV-02", header);
    assert.equal(deduplicate(canonical.valid, first.valid).skipped, 1, header);
    assert.equal(deduplicate(first.valid, canonical.valid).skipped, 1, header);
    assert.equal(
      deduplicate(statement(header, "NOV-03").valid, first.valid).added.length,
      1,
      header,
    );
  }
  assert.equal(
    guessMapping(["Bank reference", "Reference"]).reference,
    "Reference",
  );
  assert.equal(
    guessMapping([
      "Bank balance",
      "Reference notes",
      "Số tiền",
      "Nội dung tham chiếu",
      "Transaction description",
      "Ghi chú giao dịch",
    ]).reference,
    "",
  );
});
test("Vietnamese/abbreviated headers skip the correct edited and overlapping reference rows", () => {
  const parse = (header, rows) => {
    const source = readCSV(
      `Date,Description,Amount,Currency,Category,${header}\n${rows}`,
    );
    const mapping = guessMapping(source.headers);
    assert.equal(mapping.reference, source.headers.at(-1));
    const result = mapRows(source.rows, mapping, {
      currency: "USD",
      categoryMapping: { Food: "Food & drinks" },
    });
    assert.equal(result.invalid.length, 0);
    return result.valid;
  };
  // Exact rows from the bank tester's b18-reference-control-* files.
  const control = [
    "2026-11-05,Metro ride,-2.75,USD,Transport,ISO-01",
    "2026-11-15,Weekend shift,125.40,USD,Salary,ISO-02",
    '2026-11-20,"Café, downtown",-4.50,USD,Food,ISO-03',
    "2026-10-31,Prior month grocery,-20.00,USD,Food,ISO-04",
  ].join("\n");
  const existing = parse("Bank reference", control).map((t) =>
    withImportSource(t),
  );
  existing[0].amount = 3.25;
  const reloaded = validateLedger(
    JSON.parse(JSON.stringify({
      ...emptyLedger(),
      currency: "USD",
      transactions: existing,
    })),
  ).transactions;
  const before = JSON.stringify(reloaded);
  for (const header of ["Số tham chiếu", "Ref #"]) {
    const repeated = deduplicate(parse(header, control), reloaded);
    assert.equal(repeated.skipped, 4, header);
    assert.deepEqual(repeated.added, [], header);
    const overlap = deduplicate(
      parse(header, [
        "2026-11-05,Metro ride,-2.75,USD,Transport,ISO-01",
        "2026-11-05,Metro ride,-2.75,USD,Transport,ISO-01",
        "2026-11-05,Metro ride,-2.75,USD,Transport,ISO-B01",
        "2026-11-20,Bus fare,-2.50,USD,Transport,ISO-B02",
      ].join("\n")),
      reloaded,
    );
    assert.deepEqual(
      overlap.duplicates.map((t) => t.importRow), [2, 3], header,
    );
    assert.deepEqual(
      overlap.added.map((t) => t.reference), ["ISO-B01", "ISO-B02"], header,
    );
    const reused = deduplicate(
      parse(header, "2026-11-11,Unrelated card charge,-43.25,USD,Shopping,ISO-01"),
      reloaded,
    );
    assert.equal(reused.added.length, 1, header);
    assert.equal(reused.added[0].reference, "ISO-01", header);
  }
  assert.equal(JSON.stringify(reloaded), before);
});
test("CSV export/import preserves multiline quoted Vietnamese notes and bank references", () => {
  const original = {
    id: "a",
    date: "2026-11-01",
    description: "Coffee",
    amount: 90000,
    type: "expense",
    category: "Food & drinks",
    note: 'Receipt paid cash\nHóa đơn, "cà phê"',
    reference: "REF-A",
  };
  const parsed = readCSV(toCSV([original])),
    mapping = guessMapping(parsed.headers),
    result = mapRows(parsed.rows, mapping, { currency: "VND" });
  assert.equal(mapping.note, "note");
  assert.equal(result.invalid.length, 0);
  assert.equal(result.valid[0].note, original.note);
  assert.equal(result.valid[0].reference, original.reference);
  const bank = readCSV(
    "Date,Description,Amount,Memo\n2026-11-01,Receipt,-5,Paid cash",
  );
  assert.equal(
    mapRows(bank.rows, guessMapping(bank.headers)).valid[0].note,
    "Paid cash",
  );
});
test("US statement currency and ambiguous dates are explicit, not silently assumed", () => {
  const source = readCSV(
    'Date,Description,Amount,Currency\n11/04/2026,Café,"($1,234.56)",USD\n11/14/2026,Pay,2500,USD',
  );
  const map = guessMapping(source.headers);
  assert.deepEqual(importCurrencies(source, map), ["USD"]);
  assert.deepEqual(dateWarnings(source, map), {
    needsOrder: true,
    ambiguous: 1,
    dayOnly: 0,
    monthOnly: 1,
  });
  const parsed = mapRows(source.rows, map, {
    dayFirst: false,
    currency: "USD",
  });
  assert.equal(parsed.valid[0].date, "2026-11-04");
  assert.equal(parsed.valid[0].amount, 1234.56);
  assert.equal(parsed.invalid.length, 0);
});
test("foreign symbols cannot be relabeled by a conflicting currency column", () => {
  const source = readCSV(
      "Date,Description,Amount,Currency\n2026-11-08,Yen,-¥500,VND",
    ),
    mapping = guessMapping(source.headers);
  assert.deepEqual(importCurrencies(source, mapping), ["VND", "JPY/CNY"]);
  assert.equal(
    mapRows(source.rows, mapping, { currency: "VND" }).valid.length,
    0,
  );
});
test("contradictory date order blocks partial imports while malformed dates remain separate", () => {
  const source = readCSV(
      "Date,Description,Amount\n11/04/2026,One,-1\n11/14/2026,Two,-2",
    ),
    mapping = guessMapping(source.headers),
    dates = dateWarnings(source, mapping);
  assert.match(dateOrderError(dates, "day"), /conflicts/);
  assert.equal(dateOrderError(dates, "month"), "");
  const invalid = readCSV("Date,Description,Amount\n02/30/2026,Invalid,-1");
  assert.equal(
    dateOrderError(
      dateWarnings(invalid, guessMapping(invalid.headers)),
      "month",
    ),
    "",
  );
  const mixed = readCSV(
    "Date,Description,Amount\n11/14/2026,US,-1\n14/11/2026,Day,-2",
  );
  assert.match(dateOrderError(dateWarnings(mixed, mapping), "month"), /mixes/);
});
test("bank preambles, dot-grouped VND and Chase column priorities are handled", () => {
  const source = readCSV(
    "TRANSACTION STATEMENT\nAccount,0001\n\nTransaction Date,Description,Debit,Credit,Currency\n03/11/2026,Coffee,85.000,,VND\n13/11/2026,Salary,,12.500.000,VND",
  );
  assert.equal(source.headerRow, 4);
  const parsed = mapRows(source.rows, guessMapping(source.headers), {
    dayFirst: true,
    currency: "VND",
    headerRow: source.headerRow,
  });
  assert.equal(parsed.valid[0].amount, 85000);
  assert.equal(parsed.valid[1].amount, 12500000);
  const chase = readCSV(
    "Details,Posting Date,Description,Amount,Type\nDEBIT,11/03/2026,Groceries,-12.34,DEBIT_CARD\nCREDIT,11/13/2026,Pay,2500,ACH_CREDIT",
  );
  const mapping = guessMapping(chase.headers);
  assert.equal(mapping.date, "Posting Date");
  assert.equal(mapping.description, "Description");
  assert.equal(
    mapRows(chase.rows, mapping, { dayFirst: false, currency: "USD" }).valid
      .length,
    2,
  );
});
test("bank references distinguish real repeat purchases and survive backups", () => {
  const source = readCSV(
    "Date,Description,Amount,Reference,Category\n2026-11-05,Metro,-2.75,A01,Food\n2026-11-05,Metro,-2.75,A01,Food\n2026-11-05,Metro,-2.75,B01,Food",
  );
  const parsed = mapRows(source.rows, guessMapping(source.headers), {
    currency: "USD",
    categoryMapping: { Food: "Food & drinks" },
  });
  const result = deduplicate(parsed.valid, []);
  assert.equal(result.added.length, 2);
  assert.equal(result.duplicates[0].importRow, 3);
  assert.equal(parsed.valid[0].category, "Food & drinks");
  assert.equal(
    validateLedger({ ...emptyLedger(), transactions: result.added })
      .transactions[1].reference,
    "B01",
  );
});
test("bank reference identity survives edits to the amount, date, type and description", () => {
  const original = withImportSource({
    id: "original",
    date: "2026-11-05",
    description: "Metro ride",
    amount: 2.75,
    type: "expense",
    reference: "ISO-01",
  });
  const edited = {
    ...original,
    amount: 3.25,
    date: "2026-11-06",
    type: "income",
    description: "Reconciled ride",
  };
  const result = deduplicate([{ ...original, id: "reimported" }], [edited]);
  assert.equal(result.added.length, 0);
  assert.equal(result.skipped, 1);
  assert.equal(
    deduplicate(
      [{ ...original, reference: "ISO-02", importSource: undefined }],
      [edited],
    ).added.length,
    1,
  );
});
test("unsupported decoding never imports replacement characters; Unicode BOMs and chosen Windows encoding work", () => {
  assert.throws(
    () => decodeCSV(Uint8Array.from([0x43, 0x61, 0x66, 0xe9])),
    /encoding|UTF/,
  );
  assert.equal(
    decodeCSV(Uint8Array.from([0x43, 0x61, 0x66, 0xe9]), "windows-1258").text,
    "Café",
  );
  const text = "Date,Description,Amount\n2026-11-01,Café,-100";
  const bytes = new Uint8Array(2 + text.length * 2);
  bytes.set([255, 254]);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < text.length; i++)
    view.setUint16(2 + i * 2, text.charCodeAt(i), true);
  assert.equal(decodeCSV(bytes).text, text);
});
