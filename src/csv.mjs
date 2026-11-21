import { validDate } from "./finance.mjs";
export function importCurrencies(source, mapping) {
  const found = new Set(source?.currencies || []);
  for (const h of source?.headers || [])
    for (const code of h.match(/\b(?:VND|USD|EUR|GBP|JPY|CNY|CAD|AUD)\b/gi) ||
      [])
      found.add(code.toUpperCase());
  for (const row of source?.rows || []) {
    if (mapping.currency && String(row[mapping.currency] || "").trim())
      found.add(String(row[mapping.currency]).trim().toUpperCase());
    for (const field of ["amount", "debit", "credit"]) {
      const value = String(row[mapping[field]] || "");
      for (const code of value.match(
        /\b(?:VND|USD|EUR|GBP|JPY|CNY|CAD|AUD)\b/gi,
      ) || [])
        found.add(code.toUpperCase());
      if (value.includes("$")) found.add("USD");
      if (value.includes("₫")) found.add("VND");
      if (value.includes("€")) found.add("EUR");
      if (value.includes("£")) found.add("GBP");
      if (/[¥￥]/.test(value)) found.add("JPY/CNY");
    }
  }
  return [...found];
}
export function dateWarnings(source, mapping) {
  let needsOrder = false,
    ambiguous = 0,
    dayOnly = 0,
    monthOnly = 0;
  for (const row of source?.rows || []) {
    const value = String(row[mapping.date] || "").trim();
    const m = value.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-]\d{4}$/);
    if (m) {
      needsOrder = true;
      const day = validDate(value, true),
        month = validDate(value, false);
      if (day && month && day !== month) ambiguous++;
      else if (day && !month) dayOnly++;
      else if (month && !day) monthOnly++;
    }
  }
  return { needsOrder, ambiguous, dayOnly, monthOnly };
}
export function dateOrderError(dates, order) {
  if (dates.dayOnly && dates.monthOnly)
    return "This file mixes day-first and month-first dates. Correct the source dates or split the file before importing; no rows can be safely imported together.";
  if (order === "day" && dates.monthOnly)
    return (
      "Day-first conflicts with " +
      dates.monthOnly +
      (dates.monthOnly === 1 ? " date" : " dates") +
      " that can only be month-first. Choose month-first or correct the file; do not skip these rows."
    );
  if (order === "month" && dates.dayOnly)
    return (
      "Month-first conflicts with " +
      dates.dayOnly +
      (dates.dayOnly === 1 ? " date" : " dates") +
      " that can only be day-first. Choose day-first or correct the file; do not skip these rows."
    );
  return "";
}
