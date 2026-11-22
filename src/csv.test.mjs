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
  parseEntryAmount,
  usesDotThousands,
  hasLeadingPlus,
} from "./finance.mjs";
import { importCurrencies, dateWarnings, dateOrderError } from "./csv.mjs";
test("VND currency decorations and accounting signs preserve grouped expense amounts and duplicate identity", () => {
  const formats = [
    "-60.000 ₫", "(60.000)", "60.000-", "-60.000", "-60,000 ₫",
    "(60000)", "(60,000)", "(60.000 ₫)", "₫(60.000)",
    "(60.000) VND", "60.000 VND-", "-VND 60.000", "-60.000\u00a0₫",
    "(−60.000)", "(-60.000)", "(−60.000 ₫)", "(−₫60,000)",
  ];
  let existing;
  for (const value of formats) {
    const source = readCSV(
      `Ngày,Mô tả,Số tiền,Số tham chiếu\n16/11/2026,Chi thử,"${value}",QA-AMT-01`,
    );
    const result = mapRows(source.rows, guessMapping(source.headers), {
      currency: "VND", dayFirst: true,
    });
    assert.deepEqual(result.invalid, [], value);
    assert.equal(result.valid[0].amount, 60000, value);
    assert.equal(result.valid[0].type, "expense", value);
    assert.equal(result.valid[0].date, "2026-11-16", value);
    assert.equal(result.valid[0].reference, "QA-AMT-01", value);
    if (!existing) {
      existing = validateLedger({
        ...emptyLedger(), currency: "VND", transactions: result.valid,
      }).transactions;
      existing[0].amount = 65000;
    }
    assert.equal(deduplicate(result.valid, existing).skipped, 1, value);
  }
  assert.equal(parseEntryAmount("(1.200.000 VND)", "VND"), -1200000);
  assert.equal(parseEntryAmount("1.200.000 ₫", "VND"), 1200000);
});
test("copied Unicode minus signs preserve amounts and CSV duplicate identity", () => {
  const signs = ["−", "‐", "‑", "‒", "–", "—", "―", "﹣", "－"];
  const original = readCSV("Date,Description,Amount,Reference\n2026-11-16,Coffee,-60000,UNICODE-01");
  const existing = mapRows(original.rows, guessMapping(original.headers), { currency: "VND" }).valid;
  for (const sign of signs) {
    for (const amount of [`${sign}60.000`, `${sign}60.000 ₫`, `${sign}₫60,000`, `60.000${sign}`, `(${sign}60.000)`]) {
      assert.equal(parseEntryAmount(amount, "VND"), -60000, amount);
      const source = readCSV(`Date,Description,Amount,Reference\n2026-11-16,Coffee,"${amount}",UNICODE-01`);
      const result = mapRows(source.rows, guessMapping(source.headers), { currency: "VND" });
      assert.deepEqual(result.invalid, [], amount);
      assert.equal(result.valid[0].amount, 60000, amount);
      assert.equal(result.valid[0].type, "expense", amount);
      assert.equal(deduplicate(result.valid, existing).skipped, 1, amount);
    }
    for (const currency of ["USD", "EUR", "GBP"]) {
      assert.equal(parseEntryAmount(`${sign}60,000.25`, currency), -60000.25);
      assert.equal(parseEntryAmount(`(${sign}60,000.25)`, currency), -60000.25);
      assert.equal(parseEntryAmount(`${sign}60.000`, currency), null);
      assert.equal(parseEntryAmount(`(${sign}60.000)`, currency), null);
    }
    // Manual validation must diagnose copied minus variants just like ASCII,
    // without mistaking a supported decimal or comma-grouped amount for VND.
    assert.equal(usesDotThousands(`${sign}60.000`), true);
    assert.equal(usesDotThousands(`(${sign}60.000)`), true);
    assert.equal(usesDotThousands(`${sign}60.00`), false);
    assert.equal(usesDotThousands(`${sign}60,000.25`), false);
    for (const value of [`${sign}${sign}60000`, `-${sign}60000`, `${sign}60000${sign}`, `60${sign}000`, `(-${sign}60000)`]) {
      for (const currency of ["VND", "USD", "EUR", "GBP"]) {
        assert.equal(parseEntryAmount(value, currency), null, `${currency}: ${value}`);
      }
    }
  }
});
test("accounting parentheses keep an optional leading minus negative, never double-negate", () => {
  for (const currency of ["VND", "USD", "EUR", "GBP"]) {
    assert.equal(parseEntryAmount("(60,000)", currency), -60000);
    assert.equal(parseEntryAmount("(-60,000)", currency), -60000);
    assert.equal(parseEntryAmount("(−60,000)", currency), -60000);
    for (const value of ["(--60000)", "(60000", "60000)", "((60000))", "(60000)-"]) {
      assert.equal(parseEntryAmount(value, currency), null, `${currency}: ${value}`);
    }
  }
});
test("trailing-minus decimal currency amounts preserve expense direction and duplicate identity", () => {
  for (const currency of ["USD", "EUR", "GBP"]) {
    let existing;
    const symbol = { USD: "$", EUR: "€", GBP: "£" }[currency];
    for (const amount of ["20.00-", "20.00−", `${currency} 20.00-`, `${symbol}20.00-`, `20.00- ${currency}`, "(20.00)", "-20.00"]) {
      const source = readCSV(`Date,Description,Amount,Reference\n2026-11-16,Coffee,${amount},TRAIL-01`);
      const result = mapRows(source.rows, guessMapping(source.headers), { currency });
      assert.deepEqual(result.invalid, [], `${currency}: ${amount}`);
      assert.equal(result.valid[0].type, "expense");
      assert.equal(result.valid[0].amount, 20);
      if (!existing) existing = result.valid;
      assert.equal(deduplicate(result.valid, existing).skipped, 1);
    }
    assert.equal(parseEntryAmount("60,000.25-", currency), -60000.25);
    for (const amount of ["-20.00-", "+20.00-", "20.00--", "20-00", "(20.00)-", "20.000-", "20,00-", "20.00+"]) {
      assert.equal(parseEntryAmount(amount, currency), null, `${currency}: ${amount}`);
    }
  }
});
test("one leading plus denotes positive income without relaxing sign or separator validation", () => {
  assert.equal(parseEntryAmount("+60.000", "VND"), 60000);
  assert.equal(parseEntryAmount("₫ +60.000", "VND"), 60000);
  for (const currency of ["USD", "EUR", "GBP"]) {
    assert.equal(parseEntryAmount("+60.00", currency), 60);
    assert.equal(parseEntryAmount("+60,000.25", currency), 60000.25);
    assert.equal(parseEntryAmount("+60.000", currency), null);
  }
  for (const currency of ["VND", "USD", "EUR", "GBP"]) {
    for (const value of ["++60000", "+-60000", "-+60000", "(+60000)", "+60000-", "60000+", "+1,000,000,000,000,001"]) {
      assert.equal(parseEntryAmount(value, currency), null, `${currency}: ${value}`);
    }
  }
  for (const value of ["+60000", "₫ +60.000", "$ +60.00", "USD +60.00"]) {
    assert.equal(hasLeadingPlus(value), true, value);
  }
  for (const value of ["60000", "-60000", "(60000)", "60000+"]) {
    assert.equal(hasLeadingPlus(value), false, value);
  }
  assert.equal(usesDotThousands("+60.000"), true);
  assert.equal(usesDotThousands("+60.00"), false);
  assert.equal(usesDotThousands("60.000-"), true);
  assert.equal(usesDotThousands("60.000−"), true);
  assert.equal(usesDotThousands("60.00-"), false);
  const source = readCSV("Date,Description,Amount\n2026-11-16,Pay,+20.00");
  const result = mapRows(source.rows, guessMapping(source.headers), { currency: "USD" });
  assert.deepEqual(result.invalid, []);
  assert.equal(result.valid[0].type, "income");
  assert.equal(result.valid[0].amount, 20);
});
test("automatic and explicit header rows retain their effective and detected positions", () => {
  const text = "Bank export\nAccount,XXXX\nCurrency,VND\n\nDate,Description,Amount\n2026-11-16,Coffee,-60000";
  const automatic = readCSV(text);
  assert.equal(automatic.headerRow, 5);
  assert.equal(automatic.detectedHeaderRow, 5);
  assert.deepEqual(readCSV(text, { headerRow: 5 }), automatic);
  const usd = "Date,Description,Amount,Currency\n2026-11-16,Coffee,-60,USD";
  assert.deepEqual(readCSV(usd, { headerRow: 1 }), readCSV(usd));
  // Choosing another real header preserves automatic detection metadata, but
  // changes the parsed data that the importer must require reconfirming.
  const sections = `${usd}\nDate,Description,Amount,Currency\n2026-11-17,Tea,-60000,VND`;
  const changed = readCSV(sections, { headerRow: 3 });
  assert.equal(changed.headerRow, 3);
  assert.equal(changed.detectedHeaderRow, 1);
  assert.deepEqual(changed.rows.map((row) => row.Currency), ["VND"]);
});
test("VND grouping rejects malformed signs and separators without changing other currencies", () => {
  for (const value of [
    "(60.000", "60.000)", "(--60.000)", "(60.000)-", "-60.000-",
    "60.00.0", "6.00.000", "60,00", "60.000,00", "abc60.000", "6e4",
    "60..000", "[60000]", "60.000.",
  ]) assert.equal(parseEntryAmount(value, "VND"), null, value);
  for (const currency of ["USD", "EUR", "GBP", undefined]) {
    for (const value of ["-60.000", "(60.000)", "60.000-"])
      assert.equal(parseEntryAmount(value, currency), null, `${currency}: ${value}`);
    assert.equal(parseEntryAmount("(60,000.25)", currency), -60000.25);
  }
  const unsupported = readCSV("Date,Description,Amount\n2026-11-16,Unsupported,-60.000");
  const usd = mapRows(unsupported.rows, guessMapping(unsupported.headers), { currency: "USD" });
  assert.equal(usd.valid.length, 0);
  assert.match(usd.invalid[0].reason, /number format for USD/);
  assert.match(usd.invalid[0].reason, /comma thousands.*dot for decimals/);
  const source = readCSV(
    'Date,Description,Debit,Credit\n2026-11-16,Coffee,"60.000 ₫",\n2026-11-17,Salary,,"1.200.000 VND"',
  );
  const result = mapRows(source.rows, guessMapping(source.headers), { currency: "VND" });
  assert.deepEqual(result.invalid, []);
  assert.deepEqual(result.valid.map(({ amount, type }) => ({ amount, type })), [
    { amount: 60000, type: "expense" }, { amount: 1200000, type: "income" },
  ]);
  const fractional = readCSV("Date,Description,Amount\n2026-11-16,Fraction,-60.25");
  assert.match(mapRows(fractional.rows, guessMapping(fractional.headers), {
    currency: "VND",
  }).invalid[0].reason, /whole đồng/);
});
test("Vietnamese core header aliases preserve source keys and English precedence", () => {
  for (const headers of [
    ["Ngày", "Mô tả", "Số tiền"],
    ["NGÀY", "MÔ TẢ", "SỐ TIỀN"],
    ["Ngay", "Mo_ta", "So-tien"],
    [" Ngày   giao dịch ", " Mô   tả ", " Số   tiền "],
    ["Ngày hạch toán", "Nội dung giao dịch", "Số tiền giao dịch"],
    ["Ngày ghi sổ", "Nội dung", "Số tiền"],
    ["Ngày", "Mô tả", "Số tiền"].map((h) => h.normalize("NFD")),
  ]) {
    const mapping = guessMapping(headers);
    assert.deepEqual(
      [mapping.date, mapping.description, mapping.amount],
      headers,
    );
  }
  const preferred = guessMapping([
    "Ngày", "Mô tả", "Số tiền", "Date", "Description", "Amount",
  ]);
  assert.deepEqual(
    [preferred.date, preferred.description, preferred.amount],
    ["Date", "Description", "Amount"],
  );
  const unrelated = guessMapping([
    "Ngày sinh", "Ngày đến hạn", "Mã mô tả", "Ghi chú mô tả",
    "Số tiền còn lại", "Tổng số tiền", "Số tham chiếu",
  ]);
  assert.deepEqual(
    [unrelated.date, unrelated.description, unrelated.amount],
    ["", "", ""],
  );
});
test("all-Vietnamese imports retain dates, VND amounts and edited reference identity", () => {
  const source = readCSV([
    "Ngày,Mô tả,Số tiền,Số tham chiếu",
    "20/11/2026,Highlands Coffee,-60.000,VCB001",
    "21/11/2026,Tiền điện,-210.000,VCB002",
  ].join("\n"));
  const result = mapRows(source.rows, guessMapping(source.headers), {
    currency: "VND", dayFirst: true,
  });
  assert.deepEqual(result.invalid, []);
  assert.deepEqual(
    result.valid.map(({date, description, amount, type, reference}) =>
      ({date, description, amount, type, reference})),
    [
      {date:"2026-11-20",description:"Highlands Coffee",amount:60000,type:"expense",reference:"VCB001"},
      {date:"2026-11-21",description:"Tiền điện",amount:210000,type:"expense",reference:"VCB002"},
    ],
  );
  result.valid[0].amount = 65000;
  const reloaded = validateLedger(JSON.parse(JSON.stringify({
    ...emptyLedger(), currency: "VND", transactions: result.valid,
  }))).transactions;
  const repeat = readCSV([
    "Date,Description,Amount,Ref #",
    "2026-11-20,Highlands Coffee,-60000,VCB001",
    "2026-11-21,Tiền điện,-210000,VCB002",
    "2026-11-22,New purchase,-75000,VCB003",
  ].join("\n"));
  const mapped = mapRows(repeat.rows, guessMapping(repeat.headers), {currency:"VND"});
  assert.deepEqual(mapped.invalid, []);
  const overlap = deduplicate(mapped.valid, reloaded);
  assert.equal(overlap.skipped, 2);
  assert.deepEqual(overlap.added.map((t) => t.reference), ["VCB003"]);
  assert.equal(reloaded[0].amount, 65000);
});
test("Vietnamese core aliases also locate bank headers after a statement preamble", () => {
  for (const headers of [
    "Ngày,Mô tả,Số tiền,Số tham chiếu",
    "Ngay,Mo_ta,So_tien,Ref #",
    "Ngày,Mô tả,Số tiền,Số tham chiếu".normalize("NFD"),
  ]) {
    const source = readCSV([
      "SAO KÊ GIAO DỊCH", "Tài khoản,1234", headers,
      "20/11/2026,Highlands Coffee,-60000,VCB001",
    ].join("\n"));
    assert.equal(source.headerRow, 3);
    const result = mapRows(source.rows, guessMapping(source.headers), {
      currency: "VND", dayFirst: true, headerRow: source.headerRow,
    });
    assert.deepEqual(result.invalid, []);
    assert.equal(result.valid.length, 1);
    assert.equal(result.valid[0].amount, 60000);
    assert.equal(result.valid[0].reference, "VCB001");
  }
});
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
