export function importCurrencies(source, mapping) {
  const found = new Set(source?.currencies || []);
  for (const h of source?.headers || [])
    for (const code of h.match(/\b(?:VND|USD|EUR|GBP|JPY|CAD|AUD)\b/gi) || [])
      found.add(code.toUpperCase());
  for (const row of source?.rows || []) {
    if (mapping.currency && String(row[mapping.currency] || "").trim())
      found.add(String(row[mapping.currency]).trim().toUpperCase());
    for (const field of ["amount", "debit", "credit"]) {
      const value = String(row[mapping[field]] || "");
      for (const code of value.match(/\b(?:VND|USD|EUR|GBP|JPY|CAD|AUD)\b/gi) ||
        [])
        found.add(code.toUpperCase());
      if (value.includes("$")) found.add("USD");
      if (value.includes("₫")) found.add("VND");
      if (value.includes("€")) found.add("EUR");
      if (value.includes("£")) found.add("GBP");
    }
  }
  return [...found];
}
export function dateWarnings(source, mapping) {
  let needsOrder = false,
    ambiguous = 0;
  for (const row of source?.rows || []) {
    const value = String(row[mapping.date] || "").trim();
    const m = value.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-]\d{4}$/);
    if (m) {
      needsOrder = true;
      if (+m[1] <= 12 && +m[2] <= 12 && m[1] !== m[2]) ambiguous++;
    }
  }
  return { needsOrder, ambiguous };
}
