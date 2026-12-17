import Papa from "papaparse";

export const categories = [
  "Food & drinks",
  "Shopping",
  "Transport",
  "Home & bills",
  "Loan payment",
  "Entertainment",
  "Health",
  "Travel",
  "Education",
  "Other",
  "Salary",
  "Freelance",
  "Gifts",
];
export const expenseCategories = categories.filter(
  (c) => !["Salary", "Freelance", "Gifts"].includes(c),
);
// Descriptions are optional; lists and notices fall back to the category.
export const transactionTitle = (t) => t?.description || t?.category || "";
export const categoryList = (ledger) => ledger.categories || categories;
export const categoryType = (ledger, name) =>
  ledger.categoryTypes?.[name] ||
  (["Salary", "Freelance", "Gifts"].includes(name) ? "income" : "expense");
export const categoriesForType = (ledger, type) =>
  categoryList(ledger).filter(
    (c) => c === "Other" || categoryType(ledger, c) === type,
  );
export const budgetCategories = (ledger) =>
  categoriesForType(ledger, "expense");
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const monthKey = (date = today()) => date.slice(0, 7);
export const emptyLedger = () => ({
  version: 1,
  currency: "VND",
  transactions: [],
  budgets: {},
});
export const money = (value, currency = "VND", compact = false) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "VND" ? 0 : 2,
    ...(compact ? { notation: "compact", maximumFractionDigits: 1 } : {}),
  }).format(value);
export function totals(transactions, month) {
  const list = transactions.filter((t) => t.date.startsWith(month));
  const income = list
    .filter((t) => t.type === "income")
    .reduce((a, t) => a + t.amount, 0);
  const spending = list
    .filter((t) => t.type === "expense")
    .reduce((a, t) => a + t.amount, 0);
  return {
    income,
    spending,
    balance: income - spending,
    rate: income ? Math.round(((income - spending) / income) * 100) : 0,
  };
}
export function byCategory(transactions, month) {
  const sums = {};
  for (const t of transactions)
    if (t.type === "expense" && t.date.startsWith(month))
      sums[t.category] = (sums[t.category] || 0) + t.amount;
  return Object.entries(sums).sort((a, b) => b[1] - a[1]);
}
export function validDate(value, dayFirst = true) {
  let y, m, d;
  const s = String(value).trim();
  let p = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (p) [, y, m, d] = p;
  else {
    p = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
    if (!p) return null;
    y = p[3];
    m = p[dayFirst ? 2 : 1];
    d = p[dayFirst ? 1 : 2];
  }
  y = Number(y);
  m = Number(m);
  d = Number(d);
  const date = new Date(y, m - 1, d);
  if (
    y < 1900 ||
    y > 2200 ||
    date.getFullYear() !== y ||
    date.getMonth() !== m - 1 ||
    date.getDate() !== d
  )
    return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
function amountText(value) {
  return (
    String(value ?? "")
      .trim()
      // Copied bank/app amounts may use a typographic minus or dash.
      .replace(/[\u2010-\u2015\u2212\uFE63\uFF0D]/g, "-")
      .replace(/[₫$€£\s]/g, "")
      .replace(/VND|USD|EUR|GBP/gi, "")
  );
}
export function parseAmount(value) {
  let s = amountText(value);
  if (!s) return null;
  // Banks may print a single trailing minus instead of a leading one.
  if (/^[\d.,]+-$/.test(s)) s = `-${s.slice(0, -1)}`;
  const negative = /^\(-?[\d.,]+\)$/.test(s);
  // Accounting parentheses and a leading minus both mean money out, not two
  // algebraic negations. Allow one of each, but never repeated minus signs.
  if (negative) s = s.slice(1, -1).replace(/^-/, "");
  if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(s)) return null;
  const number = Number(s.replaceAll(",", "")) * (negative ? -1 : 1);
  return Number.isFinite(number) && Math.abs(number) <= 1e15 ? number : null;
}
export function parseEntryAmount(value, currency) {
  if (currency !== "VND") return parseAmount(value);
  // Remove the same currency decorations as the general parser before testing
  // grouping. Accounting parentheses may contain one already-negative amount.
  let text = amountText(value);
  if (/^\(-?[\d.,]+\)$/.test(text))
    text = `-${text.slice(1, -1).replace(/^-/, "")}`;
  else if (/^[\d.,]+-$/.test(text)) text = `-${text.slice(0, -1)}`;
  if (!/^[+-]?[\d.,]+$/.test(text)) return null;
  if (usesDotThousands(text)) text = text.replaceAll(".", "");
  return parseAmount(text);
}
// Live thousands grouping for amount fields. Commas the user typed (for
// example a decimal comma like 12,50) are left alone so validation can explain
// them instead of silently changing the amount.
export function formatAmountInput(previous, text, caret = String(text ?? "").length, currency = "VND", deletion) {
  let value = String(text ?? "");
  const commas = (v) => (String(v ?? "").match(/,/g) || []).length,
    digits = (v) => String(v ?? "").replaceAll(",", "");
  // Deleting only a separator would be undone by regrouping, so delete the
  // digit beside it instead (deletion: "forward" for Delete, else Backspace).
  if (deletion && value.length < String(previous ?? "").length && digits(value) === digits(previous)) {
    if (deletion === "forward") {
      const i = value.slice(caret).search(/\d/);
      if (i >= 0) value = value.slice(0, caret + i) + value.slice(caret + i + 1);
    } else {
      const i = value.slice(0, caret).search(/\d\D*$/);
      if (i >= 0) [value, caret] = [value.slice(0, i) + value.slice(i + 1), i];
    }
  }
  const m = value.match(currency === "VND" ? /^([+-]?)([\d,]*)$/ : /^([+-]?)([\d,]*)(\.\d{0,2})?$/);
  if (!m || commas(value) > commas(previous)) return { text: value, caret };
  // Keep a typed comma (12,5 → 12,50) until the user removes it.
  if (commas(value) && !/^[+-]?\d{1,3}(,\d{3})*(\.\d*)?$/.test(String(previous ?? "")))
    return { text: value, caret };
  const [, sign, whole, fraction = ""] = m;
  const next = sign + whole.replaceAll(",", "").replace(/\B(?=(\d{3})+(?!\d))/g, ",") + fraction;
  const keep = value.slice(0, caret).replaceAll(",", "").length;
  let pos = 0;
  for (let seen = 0; pos < next.length && seen < keep; pos++) if (next[pos] !== ",") seen++;
  return { text: next, caret: pos };
}
export const budgetLimitMax = (currency) =>
  currency === "VND" ? 1e15 : 999999999999.99;
export function budgetLimitError(value, currency) {
  if (String(value ?? "").trim() === "") return "";
  const n = parseEntryAmount(value, currency);
  // Stay well below the point where a double's spacing can change a cent.
  // Validate the original input before blur formatting can round it.
  if (n === null || n < 0 || n > budgetLimitMax(currency))
    return `Enter a limit from 0 to ${money(budgetLimitMax(currency), currency)}.`;
  if (currency === "VND" && !Number.isInteger(n))
    return "Use whole đồng amounts.";
  return "";
}
export function usesDotThousands(value) {
  const text = amountText(value)
    .replace(/^([\d.,]+)-$/, "-$1")
    .replace(/^\((-?[\d.,]+)\)$/, "$1");
  return /^[+-]?\d{1,3}(?:\.\d{3})+$/.test(text);
}
export function hasLeadingPlus(value) {
  return amountText(value).startsWith("+");
}
export function amountFormatError(currency) {
  return currency === "VND"
    ? "Invalid number format. Use whole đồng with comma or dot thousands (for example 60,000 or 60.000)."
    : `Invalid number format${currency ? ` for ${currency}` : ""}. Use comma thousands and a dot for decimals (for example 60,000 or 60.00), not dot-separated thousands.`;
}
export function entryAmountError(value, currency) {
  if (currency === "VND") return amountFormatError(currency);
  const text = amountText(value).replace(/^\((-?[\d.,]+)\)$/, "$1").replace(/-$/, "");
  if (/^[+-]?[\d,]+\.\d{3,}$/.test(text) && !usesDotThousands(value))
    return "Use at most 2 decimal places (for example 12.50).";
  if (/^[+-]?\d+,\d{1,2}$/.test(text))
    return "Use a dot for decimals, e.g. 12.50 (not 12,50).";
  return amountFormatError(currency);
}
// European bank statements choose this explicitly; never reinterpret USD's
// ambiguous dot grouping or change the manual-entry decimal convention.
export function parseCSVAmount(value, currency, numberFormat = "dot") {
  if (currency !== "EUR" || numberFormat !== "comma") return parseEntryAmount(value, currency);
  let text = amountText(value);
  if (/^[\d.,]+-$/.test(text)) text = `-${text.slice(0, -1)}`;
  if (/^\(-?[\d.,]+\)$/.test(text)) text = `-${text.slice(1, -1).replace(/^-/, "")}`;
  if (!/^[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(text)) return null;
  return parseAmount(text.replaceAll(".", "").replace(",", "."));
}
export function readCSV(text, { headerRow } = {}) {
  text = text.replace(/^\uFEFF/, "");
  if (!text.trim()) throw new Error("This file is empty. Choose a CSV containing a header row and transactions.");
  const lines = text.split(/\r?\n/);
  const detected = lines.findIndex((line) => {
    const fields = Papa.parse(line, { skipEmptyLines: true }).data[0] || [];
    const mapping = guessMapping(fields);
    return Boolean(
      mapping.date && (mapping.amount || mapping.debit || mapping.credit),
    );
  });
  let start = headerRow === undefined ? detected : headerRow - 1;
  if (start < 0) start = 0;
  if (start >= lines.length)
    throw new Error("The header row is beyond the end of this file.");
  const result = Papa.parse(lines.slice(start).join("\n"), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim(),
  });
  if (!result.meta.fields?.length || result.meta.fields.length < 2)
    throw new Error(
      "Use a CSV with date, description, and amount (or debit/credit) columns.",
    );
  if (result.errors.length) {
    const quoting = result.errors.some((e) => e.type === "Quotes");
    throw new Error(quoting
      ? "Some quoted text is incomplete. Export the statement as CSV again and check that quoted descriptions have closing quotes."
      : "The columns do not line up. Check the header row and make sure each transaction has the same number of columns, then try again.");
  }
  if (result.data.length > 10000)
    throw new Error("Import up to 10,000 rows at a time.");
  const currencies = [
    ...text
      .slice(0, Math.max(0, lines.slice(0, start).join("\n").length))
      .matchAll(/(?:currency|loại tiền)\s*[:=,]\s*([A-Z]{3})/gi),
  ].map((x) => x[1].toUpperCase());
  return {
    headers: result.meta.fields,
    rows: result.data,
    headerRow: start + 1,
    detectedHeaderRow: Math.max(0, detected) + 1,
    currencies,
  };
}
export function decodeCSV(buffer, encoding = "auto") {
  const bytes = new Uint8Array(buffer);
  let selected = encoding;
  if (encoding === "auto")
    selected =
      bytes[0] === 255 && bytes[1] === 254
        ? "utf-16le"
        : bytes[0] === 254 && bytes[1] === 255
          ? "utf-16be"
          : "utf-8";
  try {
    const text = new TextDecoder(selected, { fatal: true })
      .decode(bytes)
      .normalize("NFC");
    if (text.includes("\uFFFD")) throw Error();
    return { text, encoding: selected };
  } catch {
    throw new Error(
      "This file cannot be read as " +
        selected +
        ". Choose its encoding (Windows-1252 / Latin-1 for Western European files, or Windows-1258 for Vietnamese files) or export a UTF-8 CSV. No data was imported.",
    );
  }
}
export function guessMapping(headers) {
  const match = (patterns, normalize = (h) => h.toLowerCase()) =>
    patterns
      .map((p) => headers.find((h) => p.test(normalize(h))))
      .find(Boolean) || "";
  const foldHeader = (h) =>
    h
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/đ/g, "d")
      .replace(/[^a-z0-9]/g, "");
  // Preserve existing English-column precedence and the exact source header.
  // Accent/separator folding is only for recognizing additional aliases.
  const reference =
    match([
      /^reference$/,
      /^bank[\s_-]*ref(?:erence)?(?:[\s_-]*(?:number|no\.?|id|#))?$/,
      /transaction.?id/,
      /reference.?number/,
    ]) ||
    match(
      [
        /^(?:bank|transaction)?ref(?:erence)?(?:number|no|num|id)?$/,
        /^(?:bank)?transaction(?:id|number|no)$/,
        /^(?:so|ma)(?:thamchieu(?:giaodich)?|giaodich|gd)$/,
      ],
      foldHeader,
    );
  return {
    date:
      match([
        /^date$/,
        /transaction.?date/,
        /booking.?date/,
        /posting.?date/,
      ]) || match([/^ngay(?:giaodich|hachtoan|ghiso)?$/], foldHeader),
    description:
      match([/description/, /merchant/, /narration/, /details/]) ||
      match([/^(?:mota|noidung)(?:giaodich)?$/], foldHeader),
    amount:
      match([/^amount$/, /transaction.?amount/]) ||
      match([/^sotien(?:giaodich)?$/], foldHeader),
    debit: match([/^debit$/, /withdrawal/]) || match([/^(?:sotien)?(?:ghino|no)$/], foldHeader),
    credit: match([/^credit$/, /deposit/]) || match([/^(?:sotien)?(?:ghico|co)$/], foldHeader),
    type: match([/^type$/]),
    category: match([/^category$/]),
    currency: match([/^currency$/, /loại tiền/]),
    reference,
    note: match([/^notes?$/, /^memo$/, /ghi chú/]),
  };
}
export function mapRows(
  rows,
  mapping,
  {
    dayFirst = true,
    positiveExpenses = false,
    categoryNames = categories,
    categoryMapping = {},
    currency,
    numberFormat = "dot",
    headerRow = 1,
  } = {},
) {
  const valid = [],
    invalid = [];
  const parse = (value) => parseCSVAmount(value, currency, numberFormat);
  const formatHint = currency === "EUR" && numberFormat === "comma"
    ? "Use comma decimals and optional dot thousands, e.g. 1.234,56."
    : currency === "EUR" ? `${amountFormatError(currency)} For comma decimals, choose Comma decimals under Number format.` : amountFormatError(currency);
  for (const [index, row] of rows.entries()) {
    const date = validDate(row[mapping.date], dayFirst);
    const description = String(row[mapping.description] ?? "")
      .trim()
      .slice(0, 120);
    let amount, type;
    if (mapping.amount) {
      amount = parse(row[mapping.amount]);
      let rawType = String(row[mapping.type] || "")
        .trim()
        .toLowerCase();
      if (/(?:^|[_ -])credit(?:$|[_ -])/.test(rawType)) rawType = "credit";
      else if (/(?:^|[_ -])debit(?:$|[_ -])/.test(rawType)) rawType = "debit";
      if (
        rawType &&
        !["income", "expense", "credit", "debit"].includes(rawType)
      ) {
        invalid.push({
          row: index + headerRow + 1,
          reason: "Type must be income, expense, credit, or debit",
        });
        continue;
      }
      type = ["income", "credit"].includes(rawType)
        ? "income"
        : ["expense", "debit"].includes(rawType)
          ? "expense"
          : amount < 0 || positiveExpenses
            ? "expense"
            : "income";
    } else {
      const debit = parse(row[mapping.debit]),
        credit = parse(row[mapping.credit]);
      if (
        (String(row[mapping.debit] || "").trim() && debit === null) ||
        (String(row[mapping.credit] || "").trim() && credit === null)
      ) {
        invalid.push({
          row: index + headerRow + 1,
          reason: `Invalid debit or credit amount. ${formatHint}`,
        });
        continue;
      }
      if (debit && credit) {
        invalid.push({
          row: index + headerRow + 1,
          reason: "Both debit and credit contain an amount",
        });
        continue;
      }
      amount = debit || credit;
      type = debit ? "expense" : "income";
    }
    if (
      !date ||
      amount === null ||
      !amount ||
      !Number.isFinite(amount)
    ) {
      invalid.push({
        row: index + headerRow + 1,
        reason: !date
          ? "Invalid date"
          : amount === null
            ? formatHint
            : "Invalid or zero amount",
      });
      continue;
    }
    if (currency === "VND" && !Number.isInteger(amount)) {
      invalid.push({
        row: index + headerRow + 1,
        reason: "VND amounts must be whole đồng",
      });
      continue;
    }
    const rawCategory = String(row[mapping.category] ?? "").trim();
    const category =
      categoryNames.find(
        (c) =>
          c === categoryMapping[rawCategory] ||
          c.toLowerCase() === rawCategory.toLowerCase(),
      ) ||
      (type === "income" && categoryNames.includes("Salary")
        ? "Salary"
        : "Other");
    valid.push(
      withImportSource({
        id: crypto.randomUUID(),
        date,
        description,
        type,
        amount: Math.abs(amount),
        category,
        note: String(row[mapping.note] ?? "").slice(0, 500),
        importRow: index + headerRow + 1,
        ...(mapping.reference && row[mapping.reference]
          ? { reference: String(row[mapping.reference]).trim().slice(0, 200) }
          : {}),
      }),
    );
  }
  return { valid, invalid };
}
const sourceFields = (t) => ({
  reference: (t.reference || "").trim(),
  date: t.date,
  description: t.description.toLowerCase().trim(),
  amount: t.amount,
  type: t.type,
});
export function withImportSource(transaction, original = transaction) {
  return {
    ...transaction,
    importSource: sourceFields(original.importSource || original),
  };
}
const currentFingerprint = (t) => JSON.stringify(sourceFields(t));
export const fingerprint = (t) => currentFingerprint(t.importSource || t);
// A bank reference matches an undescribed row (an import that mapped no
// description column) to a described one, but never two described rows.
const referenceKeys = (t, lookup) =>
  [sourceFields(t.importSource || t), sourceFields(t)].map(
    (s) =>
      s.reference &&
      JSON.stringify([!s.description !== lookup, s.reference, s.date, s.amount, s.type]),
  );
const keysFor = (t, lookup) => [
  ...new Set(
    [fingerprint(t), currentFingerprint(t), ...referenceKeys(t, lookup)].filter(Boolean),
  ),
];
export const duplicateKeys = (t) => keysFor(t, false);
// Look these up in a set built from duplicateKeys.
export const matchKeys = (t) => keysFor(t, true);
export function sameImportedTransaction(a, b) {
  const keys = new Set(duplicateKeys(a));
  return matchKeys(b).some((key) => keys.has(key));
}
export function deduplicate(incoming, existing) {
  const seen = new Set(existing.flatMap(duplicateKeys));
  let skipped = 0;
  const duplicates = [];
  const added = incoming.filter((t) => {
    if (matchKeys(t).some((key) => seen.has(key))) {
      skipped++;
      duplicates.push(t);
      return false;
    }
    duplicateKeys(t).forEach((key) => seen.add(key));
    return true;
  });
  return { added, skipped, duplicates };
}
// Saved category lists predate later defaults; offer each new default once so
// a user who deletes it afterwards does not see it come back.
const CATEGORY_DEFAULTS = 2;
function withNewDefaults(names) {
  const result = [...names];
  const lower = new Set(result.map((c) => c.toLowerCase()));
  if (!lower.has("loan payment") && result.length < 100) {
    const after = result.indexOf("Home & bills");
    result.splice(after >= 0 ? after + 1 : result.indexOf("Other"), 0, "Loan payment");
  }
  return result;
}
export function validateLedger(value) {
  if (
    !value ||
    value.version !== 1 ||
    !["VND", "USD", "EUR", "GBP"].includes(value.currency) ||
    !Array.isArray(value.transactions) ||
    value.transactions.length > 50000 ||
    !value.budgets ||
    typeof value.budgets !== "object" ||
    Array.isArray(value.budgets)
  )
    throw new Error("This is not a valid Pocket backup.");
  let names =
    value.categories === undefined ? [...categories] : value.categories;
  if (
    !Array.isArray(names) ||
    names.length > 100 ||
    !names.includes("Other") ||
    names.some(
      (c) =>
        typeof c !== "string" ||
        !c.trim() ||
        c !== c.trim() ||
        c.length > 40 ||
        Object.hasOwn(Object.prototype, c),
    ) ||
    new Set(names.map((c) => c.toLowerCase())).size !== names.length
  )
    throw new Error("The backup contains invalid categories.");
  if (value.categories !== undefined && value.categoryDefaults !== CATEGORY_DEFAULTS)
    names = withNewDefaults(names);
  const ids = new Set();
  const categoryTypes = {};
  for (const [name, type] of Object.entries(value.categoryTypes || {})) {
    if (!names.includes(name) || !["income", "expense"].includes(type))
      throw new Error("The backup contains invalid category types.");
    categoryTypes[name] = type;
  }
  const transactions = value.transactions.map((t) => {
    if (
      !t ||
      typeof t.id !== "string" ||
      ids.has(t.id) ||
      validDate(t.date) !== t.date ||
      !["income", "expense"].includes(t.type) ||
      typeof t.amount !== "number" ||
      !Number.isFinite(t.amount) ||
      t.amount <= 0 ||
      t.amount > 1e15 ||
      typeof t.description !== "string" ||
      t.description.length > 120 ||
      !names.includes(t.category) ||
      (t.reference !== undefined &&
        (typeof t.reference !== "string" || t.reference.length > 200)) ||
      (t.note !== undefined &&
        (typeof t.note !== "string" || t.note.length > 500))
    )
      throw new Error("The backup contains an invalid transaction.");
    ids.add(t.id);
    if (t.importSource !== undefined) {
      const s = t.importSource;
      if (
        !s ||
        typeof s !== "object" ||
        Array.isArray(s) ||
        typeof s.reference !== "string" ||
        s.reference.length > 200 ||
        validDate(s.date) !== s.date ||
        typeof s.description !== "string" ||
        s.description.length > 120 ||
        typeof s.amount !== "number" ||
        !Number.isFinite(s.amount) ||
        s.amount <= 0 ||
        s.amount > 1e15 ||
        !["income", "expense"].includes(s.type)
      )
        throw new Error("The backup contains invalid import identity data.");
    }
    return {
      id: t.id,
      date: t.date,
      type: t.type,
      amount: t.amount,
      description: t.description,
      category: t.category,
      note: t.note || "",
      ...(t.reference ? { reference: t.reference } : {}),
      ...(t.importSource ? { importSource: sourceFields(t.importSource) } : {}),
    };
  });
  if (
    value.recurring !== undefined &&
    (!Array.isArray(value.recurring) || value.recurring.length > 200)
  )
    throw new Error("The backup contains invalid recurring items.");
  const ruleIds = new Set();
  const recurring = (value.recurring || []).map((r) => {
    const end = r?.end === undefined ? undefined : r.end;
    if (
      !r ||
      typeof r.id !== "string" ||
      !r.id ||
      r.id.length > 100 ||
      ruleIds.has(r.id) ||
      !["weekly", "monthly", "yearly"].includes(r.frequency) ||
      typeof r.start !== "string" ||
      validDate(r.start) !== r.start ||
      (end !== undefined &&
        (typeof end !== "string" || validDate(end) !== end || end < r.start)) ||
      (r.next !== null &&
        (typeof r.next !== "string" ||
          validDate(r.next) !== r.next ||
          r.next < r.start ||
          (end !== undefined && r.next > end))) ||
      !["income", "expense"].includes(r.type) ||
      typeof r.amount !== "number" ||
      !Number.isFinite(r.amount) ||
      r.amount <= 0 ||
      r.amount > 1e15 ||
      typeof r.description !== "string" ||
      r.description.length > 120 ||
      !names.includes(r.category) ||
      (r.note !== undefined &&
        (typeof r.note !== "string" || r.note.length > 500))
    )
      throw new Error("The backup contains an invalid recurring item.");
    ruleIds.add(r.id);
    return {
      id: r.id,
      description: r.description,
      type: r.type,
      amount: r.amount,
      category: r.category,
      note: r.note || "",
      frequency: r.frequency,
      start: r.start,
      ...(end !== undefined ? { end } : {}),
      next: r.next,
    };
  });
  const budgets = {};
  for (const [key, budget] of Object.entries(value.budgets)) {
    if (
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(key) ||
      !budget ||
      typeof budget !== "object" ||
      Array.isArray(budget)
    )
      throw new Error("The backup contains an invalid budget month.");
    budgets[key] = {};
    for (const [category, amount] of Object.entries(budget)) {
      if (
        !names.includes(category) ||
        typeof amount !== "number" ||
        !Number.isFinite(amount) ||
        amount < 0 ||
        amount > 1e15
      )
        throw new Error("The backup contains an invalid budget.");
      budgets[key][category] = amount;
    }
  }
  return {
    version: 1,
    currency: value.currency,
    transactions,
    budgets,
    ...(value.categories
      ? { categories: [...names], categoryDefaults: CATEGORY_DEFAULTS }
      : {}),
    ...(value.categoryTypes ? { categoryTypes } : {}),
    ...(value.recurring !== undefined ? { recurring } : {}),
  };
}
export function demoLedger() {
  const month = monthKey();
  const samples = [
    ["01", "Monthly salary", "income", 32000000, "Salary"],
    ["02", "Apartment rent", "expense", 8000000, "Home & bills"],
    ["03", "Grocery run", "expense", 865000, "Food & drinks"],
    ["04", "Grab ride", "expense", 85000, "Transport"],
    ["05", "Sunday coffee", "expense", 65000, "Food & drinks"],
    ["06", "Uniqlo essentials", "expense", 1299000, "Shopping"],
    ["08", "Internet & electricity", "expense", 1250000, "Home & bills"],
    ["10", "Dinner with friends", "expense", 420000, "Food & drinks"],
    ["12", "Freelance project", "income", 6500000, "Freelance"],
    ["13", "Bookshop visit", "expense", 285000, "Education"],
    ["15", "Weekly groceries", "expense", 740000, "Food & drinks"],
    ["16", "Cinema night", "expense", 240000, "Entertainment"],
    ["18", "Gym membership", "expense", 600000, "Health"],
    ["19", "Lunch at the office", "expense", 95000, "Food & drinks"],
    ["20", "Grab ride", "expense", 72000, "Transport"],
    ["21", "Weekend coffee", "expense", 78000, "Food & drinks"],
  ];
  const maxDay = Number(today().slice(-2));
  const transactions = samples
    .filter(([day]) => Number(day) <= maxDay)
    .map(([day, description, type, amount, category]) => ({
      id: crypto.randomUUID(),
      date: `${month}-${day}`,
      description,
      type,
      amount,
      category,
      note: "",
    }));
  return {
    version: 1,
    currency: "VND",
    transactions,
    budgets: {
      [month]: {
        "Food & drinks": 4000000,
        Shopping: 2000000,
        Transport: 800000,
        "Home & bills": 10000000,
        Entertainment: 1000000,
        Health: 1000000,
      },
    },
  };
}
export function toCSV(transactions) {
  return Papa.unparse(
    transactions.map((t) => ({
      date: t.date,
      description: t.description,
      amount: (t.type === "expense" ? -1 : 1) * t.amount,
      type: t.type,
      category: t.category,
      note: t.note,
      reference: t.reference || "",
    })),
    { escapeFormulae: true },
  );
}
