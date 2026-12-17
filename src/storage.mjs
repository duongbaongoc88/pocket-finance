import {
  categories,
  emptyLedger,
  demoLedger,
  validateLedger,
  categoryList,
} from "./finance.mjs";
import { validateSavingsPlan } from "./savings.mjs";
export const STORAGE = "pocket-finance-v1";
const modes = ["personal", "demo"];
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const ledgerEpoch = (state, mode) =>
  state.ledgerEpochs?.[mode] || "legacy";
export const categoryMoves = (state, mode) => state.categoryMoves?.[mode] || [];
export function resetLedgerEpochs(state) {
  return {
    ...state,
    ledgerEpochs: Object.fromEntries(
      modes.map((mode) => [mode, crypto.randomUUID()]),
    ),
    categoryMoves: Object.fromEntries(modes.map((mode) => [mode, []])),
  };
}
export function assertLedgerEpoch(state, mode, expected) {
  if (state.recovery || ledgerEpoch(state, mode) !== expected)
    throw new Error(
      "This ledger was cleared, restored, or recovered in another tab. The old action is no longer available; your saved ledger is unchanged.",
    );
}
function readEpochs(value) {
  if (value === undefined) return {};
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    modes.some(
      (mode) =>
        typeof value[mode] !== "string" ||
        !value[mode].length ||
        value[mode].length > 100,
    )
  )
    throw new Error("Invalid ledger identity");
  return {
    ledgerEpochs: Object.fromEntries(modes.map((mode) => [mode, value[mode]])),
  };
}
function readCategoryMoves(value) {
  if (value === undefined) return {};
  const validName = (name) =>
    typeof name === "string" &&
    name.trim() === name &&
    name.length > 0 &&
    name.length <= 40 &&
    !Object.hasOwn(Object.prototype, name);
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    modes.some(
      (mode) =>
        !Array.isArray(value[mode]) ||
        value[mode].some(
          (move) =>
            !move ||
            !validName(move.from) ||
            !validName(move.to) ||
            move.from === move.to,
        ),
    )
  )
    throw new Error("Invalid category history");
  return {
    categoryMoves: Object.fromEntries(
      modes.map((mode) => [
        mode,
        value[mode].map(({ from, to }) => ({ from, to })),
      ]),
    ),
  };
}
export function readState(raw) {
  if (!raw)
    return { mode: "demo", personal: emptyLedger(), demo: demoLedger() };
  let parsed;
  try {
    parsed = JSON.parse(raw);
    if (!["demo", "personal"].includes(parsed.mode)) throw Error();
    return {
      mode: parsed.mode,
      ...readEpochs(parsed.ledgerEpochs),
      ...readCategoryMoves(parsed.categoryMoves),
      personal: validateLedger(parsed.personal),
      demo: validateLedger(parsed.demo),
    };
  } catch {
    const personal = salvageLedger(parsed?.personal),
      demo = salvageLedger(parsed?.demo);
    return {
      mode: ["demo", "personal"].includes(parsed?.mode)
        ? parsed.mode
        : "personal",
      personal: personal.ledger,
      demo: demo.ledger,
      recovery: {
        raw,
        skipped: personal.skipped + demo.skipped,
        message:
          "Some saved data could not be read. Valid records are shown read-only. The original is untouched. Export the original data before using the recovered ledger, or restore a valid backup.",
      },
    };
  }
}
function salvageLedger(value) {
  const rawNames = Array.isArray(value?.categories)
    ? [
        ...new Set(
          value.categories.filter(
            (c) =>
              typeof c === "string" &&
              c.trim() === c &&
              c.length > 0 &&
              c.length <= 40,
          ),
        ),
      ].slice(0, 100)
    : [...categories];
  const names = [...new Map(rawNames.map((c) => [c.toLowerCase(), c])).values()]
    .filter(
      (c) => c.toLowerCase() !== "other" && !Object.hasOwn(Object.prototype, c),
    )
    .slice(0, 99);
  names.push("Other");
  const ledger = {
    ...emptyLedger(),
    currency: ["VND", "USD", "EUR", "GBP"].includes(value?.currency)
      ? value.currency
      : "VND",
    categories: names,
    categoryTypes: Object.fromEntries(
      Object.entries(value?.categoryTypes || {}).filter(
        ([c, type]) =>
          names.includes(c) && ["income", "expense"].includes(type),
      ),
    ),
  };
  let skipped = 0;
  const ids = new Set();
  for (const t of Array.isArray(value?.transactions)
    ? value.transactions
    : []) {
    try {
      const record = validateLedger({ ...ledger, transactions: [t] })
        .transactions[0];
      if (ids.has(record.id)) throw Error();
      ids.add(record.id);
      ledger.transactions.push(record);
    } catch {
      skipped++;
    }
  }
  for (const [month, budgets] of Object.entries(
    value?.budgets && typeof value.budgets === "object" ? value.budgets : {},
  )) {
    for (const [category, amount] of Object.entries(
      budgets && typeof budgets === "object" ? budgets : {},
    )) {
      try {
        validateLedger({
          ...ledger,
          transactions: [],
          budgets: { [month]: { [category]: amount } },
        });
        ledger.budgets[month] ||= {};
        ledger.budgets[month][category] = amount;
      } catch {
        skipped++;
      }
    }
  }
  if (Array.isArray(value?.recurring)) {
    ledger.recurring = [];
    for (const rule of value.recurring.slice(0, 200)) {
      try {
        const record = validateLedger({ ...ledger, transactions: [], recurring: [rule] })
          .recurring[0];
        if (ledger.recurring.some((r) => r.id === record.id)) throw Error();
        ledger.recurring.push(record);
      } catch {
        skipped++;
      }
    }
  } else if (value?.recurring !== undefined) skipped++;
  if (value?.savingsPlan !== undefined) {
    try {
      ledger.savingsPlan = validateSavingsPlan(value.savingsPlan);
    } catch {
      skipped++;
    }
  }
  return { ledger, skipped };
}
function conflict() {
  throw new Error(
    "This item changed in another tab. Close and reopen it to review the latest version before saving.",
  );
}
function mergeValue(base, next, latest) {
  if (equal(base, next)) return latest;
  if (!equal(base, latest) && !equal(next, latest)) conflict();
  return next;
}
function mergeRecords(base, next, latest) {
  const records = new Map(latest.map((t) => [t.id, t]));
  const before = new Map(base.map((t) => [t.id, t]));
  const after = new Map(next.map((t) => [t.id, t]));
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(id),
      wanted = after.get(id),
      current = records.get(id);
    if (equal(old, wanted)) continue;
    if (!equal(current, old) && !equal(current, wanted)) conflict();
    if (wanted) records.set(id, wanted);
    else records.delete(id);
  }
  return records;
}
function mergeLedger(base, next, latest) {
  const records = mergeRecords(base.transactions, next.transactions, latest.transactions);
  const rules = mergeRecords(base.recurring || [], next.recurring || [], latest.recurring || []);
  const savingsPlan = mergeValue(base.savingsPlan, next.savingsPlan, latest.savingsPlan);
  const budgets = structuredClone(latest.budgets);
  for (const month of new Set([
    ...Object.keys(base.budgets),
    ...Object.keys(next.budgets),
  ])) {
    for (const category of new Set([
      ...Object.keys(base.budgets[month] || {}),
      ...Object.keys(next.budgets[month] || {}),
    ])) {
      const amount = mergeValue(
        base.budgets[month]?.[category],
        next.budgets[month]?.[category],
        latest.budgets[month]?.[category],
      );
      if (amount === undefined) {
        if (budgets[month]) delete budgets[month][category];
      } else {
        budgets[month] ||= {};
        budgets[month][category] = amount;
      }
    }
  }
  const baseNames = categoryList(base),
    nextNames = categoryList(next),
    latestNames = categoryList(latest);
  const names = [
    ...new Set([
      ...latestNames.filter(
        (c) => !baseNames.includes(c) || nextNames.includes(c),
      ),
      ...nextNames.filter((c) => !baseNames.includes(c)),
    ]),
  ];
  const categoryTypes = {};
  for (const name of names) {
    const type = mergeValue(
      base.categoryTypes?.[name],
      next.categoryTypes?.[name],
      latest.categoryTypes?.[name],
    );
    if (type) categoryTypes[name] = type;
  }
  if (
    [...records.values(), ...rules.values()].some((t) => !names.includes(t.category)) ||
    Object.values(budgets).some((values) =>
      Object.keys(values).some((name) => !names.includes(name)),
    )
  )
    throw new Error(
      "A category changed in another tab. Choose a current category, or close and reopen the form; your draft has not been saved.",
    );
  return validateLedger({
    version: 1,
    currency: mergeValue(base.currency, next.currency, latest.currency),
    transactions: [...records.values()],
    budgets,
    categories: names,
    categoryTypes,
    ...(savingsPlan !== undefined ? { savingsPlan } : {}),
    ...(rules.size || [base, next, latest].some((l) => l.recurring)
      ? { recurring: [...rules.values()] }
      : {}),
  });
}
export function mergeState(
  base,
  next,
  latest,
  { replaceMode, categoryMove, categoryUndo } = {},
) {
  if (base.recovery || latest.recovery)
    throw new Error(
      "Saving is locked to protect unreadable data. Export the original or restore a backup first.",
    );
  const result = {
    mode: next.mode,
    ledgerEpochs: Object.fromEntries(
      modes.map((mode) => [mode, ledgerEpoch(latest, mode)]),
    ),
    categoryMoves: Object.fromEntries(
      modes.map((mode) => [mode, categoryMoves(latest, mode)]),
    ),
  };
  for (const mode of modes) {
    if (replaceMode === mode) {
      if (
        ledgerEpoch(base, mode) !== ledgerEpoch(latest, mode) ||
        !equal(base[mode], latest[mode])
      )
        throw new Error(
          "This ledger changed in another tab. Close this dialog and review the current ledger before replacing it. Nothing was replaced.",
        );
      result[mode] = next[mode];
      // This is an explicit replacement, even if its contents are identical.
      // Old drafts and Undo operations must not cross this boundary.
      result.ledgerEpochs[mode] = crypto.randomUUID();
      result.categoryMoves[mode] = [];
    } else if (ledgerEpoch(base, mode) !== ledgerEpoch(latest, mode)) {
      if (!equal(base[mode], next[mode])) conflict();
      result[mode] = latest[mode];
    } else result[mode] = mergeLedger(base[mode], next[mode], latest[mode]);
  }
  if (categoryMove && categoryMove.from !== categoryMove.to) {
    const { from, to } = categoryMove;
    const names = categoryList(result[next.mode]);
    if (
      !categoryList(base[next.mode]).includes(from) ||
      names.includes(from) ||
      !names.includes(to)
    )
      conflict();
    // Record only successful category changes under the same write lock.
    // A delete Undo starts at its own checkpoint, so reusing an old name
    // cannot redirect a later deletion through an earlier category's moves.
    result.categoryMoves[next.mode] = [
      ...categoryMoves(latest, next.mode),
      { from, to },
    ];
  }
  if (categoryUndo) {
    const mode = categoryUndo.mode;
    if (!modes.includes(mode)) conflict();
    const moves = categoryMoves(latest, mode);
    if (!equal(moves, categoryUndo.expectedMoves)) conflict();
    result.categoryMoves[mode] = categoryUndo.previousMoves;
    // The normal three-way category union appends additions. An Undo must put
    // the restored name back in its reviewed position (also the Add default),
    // while retaining any unrelated categories the canonical mutation kept.
    const ordered = categoryList(next[mode]);
    if (!equal([...ordered].sort(), [...categoryList(result[mode])].sort())) conflict();
    result[mode].categories = ordered;
  }
  return result;
}
export async function withStorageLock(write) {
  if (globalThis.navigator?.locks)
    return navigator.locks.request(STORAGE, write);
  if (!globalThis.indexedDB)
    throw new Error(
      "Saving is locked: your browser cannot safely coordinate storage. Use an up-to-date browser with storage enabled.",
    );
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("pocket-finance-write-lock", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("locks");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result,
        tx = db.transaction("locks", "readwrite");
      let result, error;
      tx.oncomplete = () => {
        db.close();
        resolve(result);
      };
      tx.onabort = () => {
        db.close();
        reject(
          error || tx.error || new Error("Could not lock browser storage."),
        );
      };
      tx.objectStore("locks").get(STORAGE).onsuccess = () => {
        try {
          result = write();
        } catch (e) {
          error = e;
          tx.abort();
        }
      };
    };
  });
}
