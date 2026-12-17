import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  Plus,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  LayoutDashboard,
  ArrowLeftRight,
  ChartNoAxesCombined,
  Settings,
  Upload,
  Download,
  Search,
  X,
  Wallet,
  Utensils,
  ShoppingBag,
  Car,
  House,
  Clapperboard,
  Heart,
  Plane,
  GraduationCap,
  Ellipsis,
  Briefcase,
  Laptop,
  Gift,
  Trash2,
  Pencil,
  ShieldCheck,
  Check,
  FileSpreadsheet,
  ExternalLink,
  Inbox,
  Target,
  TrendingUp,
  TrendingDown,
  ChartLine,
  CircleHelp,
  Repeat,
  PiggyBank,
} from "lucide-react";
import {
  categories,
  expenseCategories,
  today,
  monthKey,
  emptyLedger,
  demoLedger,
  money,
  totals,
  byCategory,
  readCSV,
  guessMapping,
  mapRows,
  deduplicate,
  toCSV,
  validateLedger,
  categoryList,
  budgetCategories,
  validDate,
  categoriesForType,
  parseEntryAmount,
  formatAmountInput,
  entryAmountError,
  hasLeadingPlus,
  budgetLimitMax,
  budgetLimitError,
  withImportSource,
} from "./finance.mjs";
import {
  addCategory,
  changeCategory,
  categoryReplacements,
  assertCategoryReview,
  undoCategoryRemoval,
} from "./categories.mjs";
import {
  STORAGE,
  readState,
  mergeState,
  ledgerEpoch,
  categoryMoves,
  resetLedgerEpochs,
  assertLedgerEpoch,
} from "./storage.mjs";
import {
  restoreDeletedTransaction,
  removeReviewedTransaction,
  appendNewTransaction,
  assertNewTransactionReview,
  replaceReviewedTransaction,
  assertTransactionCurrency,
  appendConfirmedImport,
  undoImport,
} from "./ledger-actions.mjs";
import {
  frequencies,
  dueDates,
  ruleFromTransaction,
  addRecurring,
  applyOccurrences,
  undoOccurrences,
  removeRecurring,
  restoreRecurring,
} from "./recurring.mjs";
import {
  MAX_FUNDS,
  defaultSavingsPlan,
  savingsPlanOf,
  savingsPlanErrors,
  savingsSummary,
} from "./savings.mjs";
import CSVImportModal from "./ImportModal.jsx";
import LiveMessage from "./LiveMessage.jsx";
import { queueCurrencyNotice, currencyNoticeText } from "./currency-notices.mjs";
import { ledgerStorage } from "./persistence.mjs";
import {
  monthsEnding,
  monthlyTrend,
  trackedRows,
  trendSummary,
  categoryComparison,
} from "./trends.mjs";
import "./style.css";

const categoryIcons = {
  "Food & drinks": Utensils,
  Shopping: ShoppingBag,
  Transport: Car,
  "Home & bills": House,
  Entertainment: Clapperboard,
  Health: Heart,
  Travel: Plane,
  Education: GraduationCap,
  Other: Ellipsis,
  Salary: Briefcase,
  Freelance: Laptop,
  Gifts: Gift,
};
const navItems = [
  ["overview", "Overview", LayoutDashboard],
  ["transactions", "Transactions", ArrowLeftRight, "Activity"],
  ["budgets", "Budgets", ChartNoAxesCombined],
  ["trends", "Trends", ChartLine],
  ["savings", "Savings", PiggyBank],
  ["settings", "Settings", Settings],
];
function initialState(snapshot) {
  const state = readState(snapshot.raw);
  return snapshot.error ? { ...state, recovery: {
    ...state.recovery, raw: snapshot.raw, message: snapshot.error,
  } } : state;
}
const DialogFocus = React.createContext(null);
function App({ initialSnapshot }) {
  const [store, setStore] = useState(() => initialState(initialSnapshot)),
    [storageSnapshot, setStorageSnapshot] = useState(initialSnapshot),
    [page, setPage] = useState("overview"),
    [month, setMonth] = useState(monthKey()),
    [modal, setModalState] = useState(null),
    [notice, setNotice] = useState(null),
    [undoActions, setUndoActions] = useState([]),
    [undoExpanded, setUndoExpanded] = useState(false),
    [undoBusy, setUndoBusy] = useState(false),
    [downloadAnnouncements, setDownloadAnnouncements] = useState([]),
    [downloadSpeech, setDownloadSpeech] = useState("\u00a0"),
    [currencyAnnouncements, setCurrencyAnnouncements] = useState([]),
    [currencySpeech, setCurrencySpeech] = useState(null),
    [currencySelection, setCurrencySelection] = useState(null),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [categoryFilter, setCategoryFilter] = useState("all"),
    [trendSpan, setTrendSpan] = useState(6),
    [recoveryDownloadRequested, setRecoveryDownloadRequested] = useState(false),
    [recoveryExported, setRecoveryExported] = useState(false);
  const ledger = store[store.mode],
    demo = store.mode === "demo",
    stats = totals(ledger.transactions, month),
    spending = byCategory(ledger.transactions, month),
    otherSpending = spending.slice(3).reduce((sum, [, value]) => sum + value, 0),
    budget = ledger.budgets[month] || {},
    budgetTotal = Object.values(budget).reduce((a, b) => a + b, 0);
  const categoryNames = categoryList(ledger),
    expenseNames = budgetCategories(ledger);
  const activeUndo = undoActions.filter(
    (action) =>
      !store.recovery &&
      action.mode === store.mode &&
      action.epoch === ledgerEpoch(store, action.mode),
  );
  const latestUndoId = activeUndo[0]?.id;
  const downloadAnnouncement = downloadAnnouncements[0];
  const currencyAnnouncement = currencyAnnouncements[0];
  const newestCurrencyAnnouncement = currencyAnnouncements.at(-1);
  const pendingCurrencyText = currencyNoticeText(currencyAnnouncements);
  const currencyRequestNumber = useRef(0);
  const publishedCurrencyIds = useRef([]);
  const pendingCurrency = currencySelection?.mode === store.mode
    ? currencySelection.currency
    : null;
  const downloadRequestNumber = useRef(0);
  const observedSnapshot = useRef(initialSnapshot);
  const notificationStack = useRef(null);
  const mainArea = useRef(null);
  const previousPage = useRef(page);
  const undoList = useRef(null);
  const undoFocusRestore = useRef(null);
  const undoPending = useRef(false);
  const deletePending = useRef(new Set());
  const recurringPending = useRef(false);
  const [recurringBusy, setRecurringBusy] = useState(false);
  const returnedActivation = useRef(null);
  const storeRef = useRef(store);
  const undoActionsRef = useRef(undoActions);
  const modalFocus = useRef(null),
    modalGeneration = useRef(0);
  function setModal(next) {
    if (next) {
      returnedActivation.current = null;
      if (!document.activeElement?.closest("dialog"))
        modalFocus.current = document.activeElement;
      setNotice(null);
    }
    // Native close is queued. A click can reopen an editor before that event
    // arrives: mount a fresh instance and ignore old instances' close requests.
    if (next) setModalState({ ...next, id: ++modalGeneration.current });
    else setModalState((current) => current === modal ? null : current);
  }
  storeRef.current = store;
  undoActionsRef.current = undoActions;
  const fmt = (n, compact = false) => money(n, ledger.currency, compact);
  const showBudgetBalance = !stats.income && budgetTotal > 0;
  const budgetBalance = budgetTotal - stats.spending;
  const primaryValue = stats.income
    ? fmt(stats.balance)
    : showBudgetBalance
      ? fmt(Math.abs(budgetBalance))
      : "—";
  const hasLongValues = [
    primaryValue,
    fmt(stats.income),
    fmt(stats.spending),
    `${stats.rate}%`,
    fmt(Math.abs(budgetBalance)),
  ].some((value) => value.length > 12);
  const sorted = ledger.transactions
    .filter((t) => t.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date));
  const incomeCount = sorted.filter((t) => t.type === "income").length;
  const expenseCount = sorted.length - incomeCount;
  const monthName = new Date(month + "-01T12:00:00").toLocaleDateString(
    "en-US",
    { month: "long", year: "numeric" },
  );
  useEffect(() => {
    if (!notice || notice.error || notice.kind === "undo-reset") return;
    const t = setTimeout(() => setNotice(null), 5500);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    if (!currencyAnnouncement) {
      setCurrencySpeech(null);
      return;
    }
    if (currencySpeech?.id === currencyAnnouncement.id) return;
    setCurrencySpeech(null);
    // Native popup opening/closing can cancel a live event already submitted
    // to the reader. Settle a quick selection sequence before submitting its
    // retained current notice; never postpone that notice more than two seconds.
    const due = Math.min(
      newestCurrencyAnnouncement.requestedAt + 1000,
      currencyAnnouncement.requestedAt + 2000,
    );
    const speak = setTimeout(
      () => {
        const combined = newestCurrencyAnnouncement.id !== currencyAnnouncement.id;
        const speech = {
          ...currencyAnnouncement,
          text: pendingCurrencyText,
          consumed: combined
            ? [currencyAnnouncement.id, newestCurrencyAnnouncement.id]
            : [currencyAnnouncement.id],
        };
        publishedCurrencyIds.current = speech.consumed;
        setCurrencySpeech(speech);
        // Keep the combined visible wording after the speech queue drains.
        // Do not resurrect a dismissed toast or overwrite a newer notice.
        setNotice((current) => current?.kind === "currency" &&
          current.currencyRequestId === newestCurrencyAnnouncement.id && current.text !== speech.text
          ? { ...current, text: speech.text }
          : current);
      },
      Math.max(250, due - Date.now()),
    );
    return () => clearTimeout(speak);
  }, [currencyAnnouncement, newestCurrencyAnnouncement, currencySpeech?.id, pendingCurrencyText]);
  useEffect(() => {
    if (!currencySpeech) return;
    const advance = setTimeout(() => setCurrencyAnnouncements((queue) =>
      queue.filter((item) => !currencySpeech.consumed.includes(item.id))), 2250);
    return () => clearTimeout(advance);
  }, [currencySpeech]);
  // Undo belongs to this page session, not a countdown. Checking another tab
  // or app must not silently discard the chance to restore a transaction.
  useLayoutEffect(() => {
    if (notificationStack.current) notificationStack.current.scrollTop = 0;
  }, [latestUndoId, undoExpanded]);
  useEffect(() => {
    setUndoExpanded(false);
  }, [store.mode, page, month]);
  useEffect(() => {
    if (!downloadAnnouncement) {
      setDownloadSpeech("\u00a0");
      return;
    }
    const focused = document.activeElement;
    if (focused?.closest(".toast[data-download-request]")) {
      undoFocusRestore.current = { origin: focused };
    }
    setNotice((current) =>
      current?.error || current?.kind === "undo-reset"
        ? current
        : { ...downloadAnnouncement, error: false, kind: "download" },
    );
    // The numbered request and save caveat belong in both channels.
    setDownloadSpeech(`${downloadAnnouncement.label} download requested. Request ${downloadAnnouncement.requestNumber}. Check that the file was saved.`);
    const advance = setTimeout(
      () =>
        setDownloadAnnouncements((queue) =>
          queue.filter((item) => item.id !== downloadAnnouncement.id),
        ),
      1500,
    );
    return () => {
      clearTimeout(advance);
    };
  }, [downloadAnnouncement]);
  useLayoutEffect(() => {
    const pending = undoFocusRestore.current;
    undoFocusRestore.current = null;
    if (
      pending &&
      (document.activeElement === document.body ||
        document.activeElement === pending.origin)
    ) {
      const target =
        (pending.id &&
          undoList.current?.querySelector(
            `[data-undo-id="${pending.id}"] .${pending.control}`,
          )) ||
        notificationStack.current?.querySelector("button") ||
        document.querySelector(".heading-actions button,.profile");
      target?.focus({ preventScroll: true });
    }
    revealUndoFocus(document.activeElement);
  });
  useEffect(() => {
    setUndoActions((current) => {
      const valid = current.filter(
        (action) =>
          !store.recovery && action.epoch === ledgerEpoch(store, action.mode),
      );
      return valid.length === current.length ? current : valid;
    });
  }, [store.recovery, store.ledgerEpochs?.personal, store.ledgerEpochs?.demo]);
  useLayoutEffect(() => {
    mainArea.current?.scrollTo({ top: 0, left: 0, behavior: "instant" });
    if (
      previousPage.current !== page &&
      document.activeElement === document.body
    )
      mainArea.current?.querySelector("h1")?.focus({ preventScroll: true });
    previousPage.current = page;
  }, [page]);
  useEffect(() => {
    let frame;
    const reveal = (event) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const target = event.target,
          area = mainArea.current;
        if (
          !(target instanceof HTMLElement) ||
          target !== document.activeElement ||
          target === document.body ||
          !area?.contains(target) ||
          target.closest("dialog")
        )
          return;
        const rect = target.getBoundingClientRect(),
          viewport = area.getBoundingClientRect();
        if (rect.bottom > viewport.bottom - 12)
          area.scrollBy({
            top: rect.bottom - viewport.bottom + 12,
            behavior: "instant",
          });
        else if (rect.top < viewport.top + 12)
          area.scrollBy({
            top: rect.top - viewport.top - 12,
            behavior: "instant",
          });
      });
    };
    const observer = new ResizeObserver(() => {
      reveal({ target: document.activeElement });
    });
    if (mainArea.current) observer.observe(mainArea.current);
    document.addEventListener("focusin", reveal);
    return () => {
      document.removeEventListener("focusin", reveal);
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);
  useEffect(() => {
    let syncSequence = 0;
    const sync = async (event) => {
      if (
        event?.type === "storage" &&
        event.key !== STORAGE &&
        event.key !== null
      )
        return;
      const sequence = ++syncSequence;
      try {
        const snapshot = await ledgerStorage.read();
        if (sequence !== syncSequence) return;
        const before = observedSnapshot.current;
        if (snapshot.id === before.id && snapshot.revision <= before.revision && !storeRef.current.recovery) return;
        const raw = snapshot.raw, incoming = readState(raw);
        const invalidatedModes = [
          ...new Set(
            undoActionsRef.current
              .filter(
                (action) =>
                  snapshot.id !== before.id || raw === null ||
                  incoming.recovery ||
                  action.epoch !== ledgerEpoch(incoming, action.mode),
              )
              .map((action) => action.mode),
          ),
        ];
        if (invalidatedModes.length) {
          const label =
            invalidatedModes.length > 1
              ? "your ledgers were"
              : `your ${invalidatedModes[0]} ledger was`;
          setNotice({
            kind: "undo-reset",
            text:
              raw === null
                ? "Pending Undo was cleared because saved browser data was removed in another tab."
                : `Pending Undo was cleared because ${label} cleared, restored or recovered in another tab.`,
          });
        }
        if (raw === null) setUndoActions([]);
        observedSnapshot.current = snapshot;
        setStorageSnapshot(snapshot);
        setStore((current) => ({ ...incoming, mode: current.mode }));
        setRecoveryDownloadRequested(false);
        setRecoveryExported(false);
      } catch (error) {
        if (sequence === syncSequence) setStore((current) => ({ ...current,
          recovery: { raw: observedSnapshot.current.raw, message: error.message },
        }));
      }
    };
    const unsubscribe = ledgerStorage.subscribe(sync);
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    sync();
    return () => {
      ++syncSequence;
      unsubscribe();
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
    };
  }, []);
  function notify(text, error = false, action = null, undoState = store) {
    if (action) {
      setNotice(null);
      setUndoExpanded(false);
      setUndoActions((current) => [
        {
          ...action,
          id: crypto.randomUUID(),
          mode: undoState.mode,
          epoch: ledgerEpoch(undoState, undoState.mode),
          text: action.text || text,
        },
        ...current,
      ]);
    } else setNotice({ text, error });
  }
  async function runUndo(action) {
    if (undoPending.current) return;
    undoPending.current = true;
    setUndoBusy(true);
    try {
      if (await action.run()) removeUndoAction(action.id);
    } finally {
      undoPending.current = false;
      setUndoBusy(false);
    }
  }
  function removeUndoAction(id) {
    const origin = document.activeElement;
    if (origin?.closest("[data-undo-id]")?.dataset.undoId === id) {
      const index = activeUndo.findIndex((action) => action.id === id);
      const adjacent = activeUndo[index + 1] || activeUndo[index - 1];
      undoFocusRestore.current = {
        origin,
        id: adjacent?.id,
        control: origin.classList.contains("undo-button")
          ? "undo-button"
          : "undo-dismiss",
      };
    }
    setUndoActions((current) => current.filter((action) => action.id !== id));
  }
  function revealUndoFocus(target) {
    const list = notificationStack.current;
    if (!(target instanceof HTMLElement) || !list?.contains(target)) return;
    const viewport = list.getBoundingClientRect();
    const row =
      target.closest(".toast")?.getBoundingClientRect() ||
      target.getBoundingClientRect();
    const rect =
      row.height <= list.clientHeight - 8
        ? row
        : target.getBoundingClientRect();
    if (rect.top < viewport.top + 4)
      list.scrollTop += rect.top - viewport.top - 4;
    else if (rect.bottom > viewport.bottom - 4)
      list.scrollTop += rect.bottom - viewport.bottom + 4;
  }
  function editTransaction(transaction) {
    setModal({ type: "transaction", transaction });
  }
  async function persist(next, options = {}) {
    const base = options.baseOverride || store;
    try {
      const snapshot = await ledgerStorage.mutate((snapshot) => {
        const raw = snapshot.raw;
        const latest = raw
          ? readState(raw)
          : observedSnapshot.current.raw === null
            ? base
            : resetLedgerEpochs({
                mode: base.mode,
                personal: emptyLedger(),
                demo: emptyLedger(),
              });
        let merged;
        if (options.recoverRaw !== undefined) {
          if (raw !== options.recoverRaw)
            throw new Error(
              "Saved data changed in another tab. Review the latest data before recovering.",
            );
          merged = resetLedgerEpochs({
            mode: next.mode,
            personal: validateLedger(next.personal),
            demo: validateLedger(next.demo),
          });
        } else {
          if (latest.recovery) {
            setStore({ ...latest, mode: base.mode });
            throw new Error(
              "Saving is locked to protect unreadable data. Export the original or restore a valid backup first.",
            );
          }
          merged = options.mutateLatest
            ? mergeState(latest, options.mutateLatest(latest, snapshot), latest, options)
            : mergeState(base, next, latest, options);
        }
        return JSON.stringify(merged);
      });
      const saved = readState(snapshot.raw), before = observedSnapshot.current;
      if (snapshot.id !== before.id || snapshot.revision >= before.revision) {
        observedSnapshot.current = snapshot;
        setStorageSnapshot(snapshot);
        setStore(saved);
      }
      return saved;
    } catch (e) {
      // A rejected draft can have missed both the data and review-token signal.
      // Resync from the authoritative store, never from a cached legacy mirror.
      try {
        const snapshot = await ledgerStorage.read(), before = observedSnapshot.current;
        if (snapshot.id !== before.id || snapshot.revision >= before.revision) {
          observedSnapshot.current = snapshot;
          setStorageSnapshot(snapshot);
          setStore((current) => ({ ...readState(snapshot.raw), mode: current.mode }));
        }
      } catch {}
      notify(
        e instanceof DOMException
          ? "Could not save. Browser storage may be full or disabled. Export a backup before leaving."
          : e.message,
        true,
      );
      return false;
    }
  }
  async function update(next, message, options = {}) {
    const saved = await persist({ ...store, [store.mode]: next }, options);
    if (saved) {
      if (message) notify(message);
      return saved;
    }
    return false;
  }
  async function mutateLatestLedger(
    mode,
    mutation,
    expectedEpoch = ledgerEpoch(store, mode),
  ) {
    const current = storeRef.current;
    return persist(current, {
      baseOverride: current,
      mutateLatest: (latest, snapshot) => {
        // Check inside the shared write lock, not just in the storage event:
        // that event may still be queued when an old Undo is activated.
        try {
          assertLedgerEpoch(latest, mode, expectedEpoch);
        } catch (error) {
          setStore({ ...latest, mode: current.mode });
          throw error;
        }
        return {
          ...latest,
          mode: current.mode,
          [mode]: mutation(latest[mode], latest, snapshot),
        };
      },
    });
  }
  async function switchMode(mode) {
    if (await persist({ ...store, mode })) {
      setPage("overview");
      setMonth(monthKey());
      setModal(null);
      notify(
        mode === "personal"
          ? "Your personal ledger is ready. Add your first transaction."
          : "You’re exploring sample data. Your personal ledger is unchanged.",
      );
    }
  }
  function shiftMonth(n) {
    const d = new Date(month + "-01T12:00:00");
    d.setMonth(d.getMonth() + n);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  async function saveTransaction(t, original, { another = false, openedEpoch, enteredCurrency, repeat } = {}) {
    // Legacy imported rows acquire their pre-edit identity before fields change.
    if (original && (original.reference || original.importSource))
      t = withImportSource(t, original);
    const mode = store.mode,
      editing = Boolean(original);
    const saved = await persist(store, {
      mutateLatest: (latest) => {
        const target = latest[mode];
        let next;
        if (editing) {
          next = replaceReviewedTransaction(target, original, t);
          // Save and Delete use the same canonical row-level review. A restore
          // alone must not discard a draft when its original row is unchanged.
          // Non-row failures retain the editor and its draft for review/retry.
          assertTransactionCurrency(target, enteredCurrency);
          if (!categoriesForType(target, t.type).includes(t.category))
            throw new Error(
              "This category is no longer available. Choose a current category; your draft is kept.",
            );
        } else {
          assertNewTransactionReview(ledgerEpoch(latest, mode), openedEpoch);
          next = appendNewTransaction(target, t, enteredCurrency);
          if (repeat) next = addRecurring(next, ruleFromTransaction(t, repeat));
        }
        return { ...latest, mode, [mode]: next };
      },
    });
    if (saved) {
      const epoch = ledgerEpoch(saved, mode),
        message = editing ? "Transaction updated" : "Transaction added";
      const feedback = `${message} · ${new Date(t.date + "T12:00:00").toLocaleDateString("en-US", { month: "long", year: "numeric" })}${repeat ? ` · Repeats ${frequencies[repeat].toLowerCase()}` : ""}`;
      setMonth(t.date.slice(0, 7));
      // A still-open native dialog makes page-level notices inert. The form
      // owns this success feedback until it closes or the next submit begins.
      if (another) setNotice(null);
      else {
        // Coalesce a rapid second Enter on the control receiving focus back.
        // Other controls, navigation and pointer activation stay available.
        returnedActivation.current = {
          target: modalFocus.current,
          until: performance.now() + 350,
        };
        notify(feedback);
        setModal(null);
      }
      return { epoch, message: feedback };
    }
  }
  async function chooseCurrency(currency) {
    // Same-value synthetic events are not a first change.
    if (currency === (pendingCurrency ?? ledger.currency)) return;
    const mode = store.mode,
      id = ++currencyRequestNumber.current;
    // A controlled select must update synchronously. Waiting
    // for the storage lock reverts its native value first,
    // producing spurious old-currency accessibility events.
    setCurrencySelection({ currency, mode, id });
    try {
      let fromCurrency;
      const saved = await mutateLatestLedger(mode, (latest) => {
        // Remember the actual committed predecessor, not a
        // potentially stale or pending select value.
        fromCurrency = latest.currency;
        return { ...latest, currency };
      });
      if (!saved) return;
      const text = currencyNoticeText([{ id, currency, fromCurrency }]);
      setNotice({ text, error: false, kind: "currency", currencyRequestId: id });
      // Only unpublished changes form the next first/newest
      // burst; a recent spoken head is not a new first change.
      const announcement = {
        id,
        currency,
        fromCurrency,
        requestedAt: Date.now(),
        text,
      };
      setCurrencyAnnouncements((queue) =>
        queueCurrencyNotice(queue, announcement, publishedCurrencyIds.current),
      );
    } finally {
      setCurrencySelection((selection) =>
        selection?.id === id ? null : selection,
      );
    }
  }
  async function withRecurringLock(run) {
    if (recurringPending.current) return;
    recurringPending.current = true;
    setRecurringBusy(true);
    try {
      return await run();
    } finally {
      recurringPending.current = false;
      setRecurringBusy(false);
    }
  }
  function handleRecurring(items, skip = false) {
    return withRecurringLock(async () => {
      const mode = store.mode,
        reviewedCurrency = ledger.currency,
        ids = new Set(items.map((i) => i.ruleId)),
        first = (ledger.recurring || []).find((r) => r.id === items[0].ruleId);
      let before = [], after = [], posted = [];
      const saved = await mutateLatestLedger(mode, (latest) => {
        if (!skip) assertTransactionCurrency(latest, reviewedCurrency);
        const result = applyOccurrences(latest, items, { skip });
        before = (latest.recurring || []).filter((r) => ids.has(r.id));
        after = result.ledger.recurring.filter((r) => ids.has(r.id));
        posted = result.posted;
        return result.ledger;
      });
      if (!saved) return;
      const epoch = ledgerEpoch(saved, mode),
        when = new Date(items[0].date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const text = skip
        ? `Skipped “${first?.description}” for ${when}`
        : items.length === 1
          ? `Added “${first?.description}” for ${when}`
          : `Added ${items.length} recurring transactions`;
      notify(text, false, {
        label: "Undo",
        run: async () => {
          const undone = await mutateLatestLedger(
            mode,
            (latest) => undoOccurrences(latest, before, after, posted),
            epoch,
          );
          if (undone) notify(skip ? "Skip undone" : "Recurring transactions removed");
          return Boolean(undone);
        },
      }, saved);
    });
  }
  function stopRecurring(rule) {
    return withRecurringLock(async () => {
      const mode = store.mode,
        index = (ledger.recurring || []).findIndex((r) => r.id === rule.id);
      const saved = await mutateLatestLedger(mode, (latest) => removeRecurring(latest, rule));
      if (!saved) return;
      const epoch = ledgerEpoch(saved, mode);
      notify(`Stopped “${rule.description}”. Past transactions are kept.`, false, {
        label: "Undo",
        run: async () => {
          const undone = await mutateLatestLedger(
            mode,
            (latest) => restoreRecurring(latest, rule, index),
            epoch,
          );
          if (undone) notify(`“${rule.description}” repeats again`);
          return Boolean(undone);
        },
      }, saved);
    });
  }
  async function removeTransaction(id, original) {
    const operation = `${store.mode}:${id}`;
    if (deletePending.current.has(operation)) return;
    deletePending.current.add(operation);
    try {
      return await removeTransactionOnce(id, original);
    } finally {
      deletePending.current.delete(operation);
    }
  }
  async function removeTransactionOnce(id, original) {
    const mode = store.mode,
      reviewed = original || ledger.transactions.find((t) => t.id === id) || { id };
    let deleted, originalIds, staleReview = false;
    const saved = await persist(store, {
      mutateLatest: (latest) => {
        const target = latest[mode];
        deleted = target.transactions.find((t) => t.id === id);
        // Check the reviewed row inside the atomic write, even if this tab
        // has not received the other tab's restore/delete notification yet.
        let next;
        try {
          next = removeReviewedTransaction(target, reviewed);
        } catch (error) {
          staleReview = true;
          throw error;
        }
        originalIds = new Set(target.transactions.map((t) => t.id));
        return { ...latest, mode: store.mode, [mode]: next };
      },
    });
    if (staleReview) {
      // persist already announced the rejection. Do not leave an obsolete
      // row open after a missing/changed-row rejection.
      // Ordinary storage failures keep the editor available for retry.
      setModal(null);
      return false;
    }
    if (saved) {
      // A reviewed Delete may cross a restore. Its new Undo belongs to the
      // committed ledger, not the epoch captured by this pending handler.
      const categoryCheckpoint = categoryMoves(saved, mode).length,
        deletedEpoch = ledgerEpoch(saved, mode);
      setModal(null);
      notify("Transaction deleted", false, {
        label: "Undo",
        text: `Deleted “${deleted.description}”`,
        run: async () => {
          let restored = false;
          if (
            await mutateLatestLedger(mode, (target, latest) => {
              const moves = categoryMoves(latest, mode);
              if (moves.length < categoryCheckpoint)
                throw new Error(
                  "Undo stopped because category history changed. Your ledger is unchanged.",
                );
              const next = restoreDeletedTransaction(
                target,
                deleted,
                originalIds,
                moves.slice(categoryCheckpoint),
              );
              restored = next !== target;
              return next;
            }, deletedEpoch)
          ) {
            notify(
              restored
                ? "Transaction restored"
                : "This transaction is already in your ledger. Nothing was duplicated.",
            );
            return true;
          }
          return false;
        },
      }, saved);
    }
  }
  function exportOriginal() {
    if (typeof store.recovery?.raw === "string") {
      requestDownload(
        store.recovery.raw,
        `pocket-original-${today()}.json`,
        "application/json",
        "Original data",
      );
      setRecoveryDownloadRequested(true);
    }
  }
  async function acceptRecovery() {
    if (
      recoveryExported &&
      (await persist(store, { recoverRaw: store.recovery.raw }))
    ) {
      setRecoveryDownloadRequested(false);
      setRecoveryExported(false);
      setUndoActions([]);
      notify(
        "Recovered ledger saved. Keep the original download for any skipped records.",
      );
    }
  }
  function requestDownload(content, name, type, label) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    // Anchor downloads cannot report whether the user saved or canceled.
    // Never claim completion or unlock recovery based on the request alone.
    const text = `${label} download requested. Check that the file was saved.`;
    const announcement = {
      id: crypto.randomUUID(),
      requestNumber: ++downloadRequestNumber.current,
      label,
      text,
    };
    setDownloadAnnouncements((queue) => [...queue, announcement]);
  }
  function exportCSV() {
    if (!ledger.transactions.length) {
      notify("Add a transaction before exporting.", true);
      return;
    }
    requestDownload(
      toCSV(ledger.transactions),
      `pocket-transactions-${today()}.csv`,
      "text/csv;charset=utf-8",
      "CSV",
    );
  }
  function backup() {
    requestDownload(
      JSON.stringify(ledger, null, 2),
      `pocket-${demo ? "demo" : "backup"}-${today()}.json`,
      "application/json",
      "Backup",
    );
  }
  async function restore(file) {
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024)
        throw Error("Choose a backup smaller than 10 MB.");
      const data = validateLedger(JSON.parse(await file.text()));
      setModal({ type: "restore", data, original: store });
    } catch (e) {
      notify(
        e instanceof SyntaxError
          ? "This file isn’t a valid Pocket Finance backup. Choose a JSON backup exported from Settings. Your ledger is unchanged."
          : e.message,
        true,
      );
    }
  }
  const jumpTransactions = () => {
    setPage("transactions");
    setFilter("all");
    setSearch("");
    setCategoryFilter("all");
  };
  return (
    <DialogFocus.Provider value={{ focus: modalFocus, notice }}>
      <div
        className="app-shell"
        onKeyDownCapture={(event) => {
          if (event.key !== "Enter") {
            returnedActivation.current = null;
            return;
          }
          if (event.nativeEvent.isComposing ||
              event.target.closest("textarea,[contenteditable='true']")) return;
          // Held Enter cannot follow restored focus into a fresh form. A
          // distinct rapid second press also belongs to the completed action.
          const returned = returnedActivation.current;
          if (event.repeat || (!modal && returned?.target === event.target &&
              performance.now() < returned.until)) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        <aside className="sidebar">
          <a
            className="brand"
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setPage("overview");
            }}
          >
            <img src="/icon.svg" alt="" />
            <span>
              pocket<span className="brand-dot">.</span>
            </span>
          </a>
          <div className="workspace">
            <div className="avatar" aria-hidden="true">
              N
            </div>
            <div>
              <strong>My personal space</strong>
              <span>One step closer to clarity</span>
            </div>
          </div>
          <p className="nav-label">YOUR MONEY</p>
          <nav aria-label="Main navigation">
            {navItems.map(([key, label, Icon]) => (
              <button
                key={key}
                className={`nav-item ${page === key ? "active" : ""}`}
                onClick={() => setPage(key)}
                aria-current={page === key ? "page" : undefined}
              >
                <Icon aria-hidden="true" size={19} />
                <span>{label}</span>
                {page === key && <span className="nav-dot" />}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="privacy-icon">
              <ShieldCheck aria-hidden="true" size={23} />
            </div>
            <strong>Just you and your money.</strong>
            <p>
              Your ledger stays in this browser. No bank login. No tracking.
            </p>
            <button className="text-button" onClick={() => setPage("settings")}>
              About your data <ArrowRight aria-hidden="true" size={14} />
            </button>
          </div>
        </aside>
        {/* A fresh scroll viewport cancels the previous page's native End/kinetic scroll. */}
        <div className="main-area" ref={mainArea} key={page}>
          <header className="topbar" onMouseDown={(event) => {
            // The existing workspace header is the permanent safe landing for
            // transaction actions. A trailing click must not steal returned
            // focus; real header controls retain their normal behavior.
            if (!event.target.closest("button,a,input,select,textarea")) event.preventDefault();
          }}>
            <div className="breadcrumb">
              My workspace <span>/</span>
              <strong>{navItems.find((x) => x[0] === page)?.[1]}</strong>
            </div>
            <div className="topbar-right">
              <span className="local-tag">
                <span /> Saved on this device
              </span>
              {/* Settings stays in the sidebar/bottom navigation. Keep this
                  entire header neutral beneath transaction actions and X. */}
            </div>
          </header>
          <main className={page === "budgets" ? "budgets-page" : undefined}>
            {store.recovery && (
              <div className="alert error" role="alert">
                <p>
                  {store.recovery.message}
                  {store.recovery.skipped > 0
                    ? ` ${store.recovery.skipped} invalid record${store.recovery.skipped === 1 ? "" : "s"} skipped in this read-only view.`
                    : ""}
                </p>
                <div className="recovery-actions">
                  <button
                    className="secondary"
                    onClick={exportOriginal}
                    disabled={store.recovery.raw === null}
                  >
                    Export original data
                  </button>
                  <button
                    className="secondary"
                    disabled={!recoveryExported}
                    onClick={acceptRecovery}
                  >
                    Use recovered ledger
                  </button>
                  <button
                    className="secondary"
                    onClick={() => setPage("settings")}
                  >
                    Restore a backup
                  </button>
                </div>
                {recoveryDownloadRequested && (
                  <label className="recovery-confirmation">
                    <input
                      type="checkbox"
                      checked={recoveryExported}
                      onChange={(e) => setRecoveryExported(e.target.checked)}
                    />
                    I checked that the original data file was saved.
                  </label>
                )}
              </div>
            )}
            {demo && (
              <div className="demo-banner">
                <span>
                  <span className="demo-badge">DEMO</span> A little inspiration.
                  You’re exploring sample data.
                </span>
                <button onClick={() => switchMode("personal")}>
                  Start my own ledger <ArrowRight aria-hidden="true" size={15} />
                </button>
              </div>
            )}
            <div className="page-heading">
              <div>
                <div className="eyebrow">YOUR MONEY, A LITTLE CLEARER</div>
                <h1 tabIndex={-1}>
                  {page === "overview"
                    ? "The bigger picture."
                    : page === "transactions"
                      ? "Every little detail."
                      : page === "budgets"
                        ? "Make room for what matters."
                        : page === "trends"
                          ? "See how things change."
                        : page === "savings"
                          ? "Give every saving a purpose."
                        : "Make yourself at home."}
                </h1>
                <p>
                  {page === "overview"
                    ? "A simple look at where you are and where your money goes."
                    : page === "transactions"
                      ? "Your income and spending, all in one place."
                      : page === "budgets"
                        ? "A little intention today. More possibilities tomorrow."
                        : page === "trends"
                          ? "Your months side by side, so patterns are easier to spot."
                        : page === "savings"
                          ? "Split what you save into funds, such as emergencies, investing and travel."
                        : "Your preferences, your data, your peace of mind."}
                </p>
              </div>
              <div className="heading-actions">
                {page === "budgets" && (
                  <button
                    className="secondary"
                    onClick={() => setModal({ type: "budget" })}
                  >
                    <Pencil aria-hidden="true" size={16} /> Edit budgets
                  </button>
                )}
                {page !== "settings" && (
                  <button
                    className="primary"
                    onClick={() => setModal({ type: "transaction" })}
                  >
                    <Plus aria-hidden="true" size={17} /> Add transaction
                  </button>
                )}
              </div>
            </div>
            {page !== "settings" && (
              <div className="period-row">
                <div className="month-picker">
                  <button
                    aria-label="Previous month"
                    onClick={() => shiftMonth(-1)}
                  >
                    <ChevronLeft aria-hidden="true" size={17} />
                  </button>
                  <label className="month-label">
                    {monthName}
                    <input
                      aria-label="Select month"
                      type="month"
                      value={month}
                      onChange={(e) => {
                        if (e.target.value) setMonth(e.target.value);
                      }}
                    />
                  </label>
                  <button aria-label="Next month" onClick={() => shiftMonth(1)}>
                    <ChevronRight aria-hidden="true" size={17} />
                  </button>
                </div>
                <div className="period-side">
                  <div className="period-note">
                    <span className="live-dot" />{" "}
                    {month === monthKey()
                      ? sorted.some((t) => t.date > today()) ? "Full month (includes upcoming)" : "This month so far"
                      : "Monthly overview"}
                  </div>
                  {page === "overview" && (
                    <label className="currency-picker">
                      <span>Currency</span>
                      <select
                        value={pendingCurrency ?? ledger.currency}
                        aria-busy={pendingCurrency !== null}
                        aria-describedby="currency-picker-help"
                        onChange={(e) => chooseCurrency(e.target.value)}
                      >
                        {currencyChoices.map(([code, name]) => (
                          <option key={code} value={code}>{code} — {name}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {page === "overview" && (
                    <span id="currency-picker-help" className="sr-only">
                      Changes the label only; amounts are not converted.
                    </span>
                  )}
                </div>
              </div>
            )}
            {page === "overview" && (
              <>
                <section
                  className={`stats-grid ${hasLongValues ? "has-long-values" : ""}`}
                  aria-label="Monthly summary"
                >
                  <div className="stat-card balance-card">
                    <div className="stat-top">
                      <span>
                        {stats.income
                          ? "Left this month"
                          : showBudgetBalance
                            ? budgetBalance < 0
                              ? "Over budget this month"
                              : "Budget left this month"
                            : "Income not entered"}
                      </span>
                      <Wallet aria-hidden="true" size={19} />
                    </div>
                    <div className="stat-value">{primaryValue}</div>
                    <div className="stat-foot">
                      {stats.income ? (
                        "Income minus expenses"
                      ) : showBudgetBalance ? (
                        "Budget minus all expenses · Income not entered"
                      ) : (
                        <>
                          Expenses recorded:{" "}
                          <span className="money-amount">
                            {fmt(stats.spending)}
                          </span>
                        </>
                      )}{" "}
                      <ArrowUpRight aria-hidden="true" size={15} />
                    </div>
                  </div>
                  <Stat
                    label="Money in"
                    value={fmt(stats.income)}
                    icon={ArrowDownLeft}
                    tone="green"
                    foot={`${incomeCount} income transaction${incomeCount === 1 ? "" : "s"}`}
                  />
                  <Stat
                    label="Money out"
                    value={fmt(stats.spending)}
                    icon={ArrowUpRight}
                    tone="orange"
                    foot={`${expenseCount} expense transaction${expenseCount === 1 ? "" : "s"}`}
                  />
                  <Stat
                    label="Savings rate"
                    value={stats.income ? `${stats.rate}%` : "—"}
                    icon={TrendingUp}
                    tone="blue"
                    foot={
                      stats.income
                        ? "Of this month’s income"
                        : "Add income to see your rate"
                    }
                  />
                </section>
                {!!ledger.recurring?.length && (
                  <RecurringPanel
                    rules={ledger.recurring}
                    today={today()}
                    fmt={fmt}
                    busy={recurringBusy}
                    onApply={handleRecurring}
                    onStop={stopRecurring}
                  />
                )}
                <div className="overview-grid">
                  <section className="panel cashflow-panel">
                    <div className="panel-heading">
                      <div>
                        <h2>Money in, money out</h2>
                        <p>Your monthly rhythm, at a glance.</p>
                      </div>
                      <div className="chart-legend">
                        <span>
                          <i className="in" />
                          Income
                        </span>
                        <span>
                          <i className="out" />
                          Expenses
                        </span>
                      </div>
                    </div>
                    <Cashflow
                      transactions={sorted}
                      month={month}
                      monthName={monthName}
                      fmt={fmt}
                    />
                    <div className="chart-bottom">
                      <span>
                        <span className="tiny-icon" aria-hidden="true">
                          <TrendingUp aria-hidden="true" size={14} />
                        </span>
                        {!sorted.length
                          ? "Add your first transaction to see your monthly rhythm."
                          : !stats.income
                            ? "Expenses recorded. Add income when you’re ready to see your balance."
                            : stats.balance >= 0
                              ? "You’re spending less than you earn."
                              : "Your spending is ahead of your income."}
                      </span>
                      <strong>
                        {stats.income ? `${stats.rate}% kept` : "Keep tracking"}
                      </strong>
                    </div>
                  </section>
                  <section className="panel breakdown-panel">
                    <div className="panel-heading">
                      <div>
                        <h2>Where it went</h2>
                        <p>The things your money made happen.</p>
                      </div>
                      <span className="round-icon">
                        <ChartNoAxesCombined aria-hidden="true" size={17} />
                      </span>
                    </div>
                    <Donut
                      spending={spending}
                      total={stats.spending}
                      fmt={fmt}
                    />
                    <div className="category-legend">
                      {spending.slice(0, 3).map(([name, value], i) => (
                        <button
                          key={name}
                          onClick={() => {
                            jumpTransactions();
                            setCategoryFilter(name);
                          }}
                        >
                          <i className={`cat-dot c${i}`} />
                          <span className="category-legend-details">
                            <span>{name}</span>
                            <span className="category-legend-amount">
                              {fmt(value)}
                            </span>
                          </span>
                          <strong>
                            {Math.round((value / stats.spending) * 100)}%
                          </strong>
                        </button>
                      ))}
                      {spending.length > 3 && (
                        <div>
                          <i className="cat-dot c3" />
                          <span className="category-legend-details">
                            <span>Everything else</span>
                            <span className="category-legend-amount">
                              {fmt(otherSpending)}
                            </span>
                            <span>Combined total · not a filter</span>
                          </span>
                          <strong>
                            {Math.round((otherSpending / stats.spending) * 100)}
                            %
                          </strong>
                        </div>
                      )}
                    </div>
                  </section>
                  <section className="panel recent-panel">
                    <div className="panel-heading">
                      <div>
                        <h2>Recent transactions</h2>
                        <p>A few of your latest comings and goings.</p>
                      </div>
                      <button
                        className="text-button"
                        onClick={jumpTransactions}
                      >
                        View all <ArrowRight aria-hidden="true" size={15} />
                      </button>
                    </div>
                    <TransactionList
                      list={sorted.slice(0, 5)}
                      fmt={fmt}
                      onEdit={editTransaction}
                    />
                  </section>
                  <section className="panel budget-panel">
                    <div className="panel-heading">
                      <div>
                        <h2>A plan for your spending</h2>
                        <p>Small limits. A little more freedom.</p>
                      </div>
                    </div>
                    {Object.keys(budget).length ? (
                      <div className="budget-preview">
                        {Object.entries(budget)
                          .slice(0, 3)
                          .map(([category, limit]) => (
                            <BudgetMeter
                              key={category}
                              category={category}
                              limit={limit}
                              spent={
                                spending.find((x) => x[0] === category)?.[1] ||
                                0
                              }
                              fmt={fmt}
                            />
                          ))}
                      </div>
                    ) : (
                      <div className="small-empty">
                        <Target aria-hidden="true" size={28} />
                        <p>Give your money a little direction.</p>
                      </div>
                    )}
                    <button
                      className="wide-secondary"
                      onClick={() => setPage("budgets")}
                    >
                      {Object.keys(budget).length
                        ? "See your budgets"
                        : "Create a budget"}
                      <ArrowRight aria-hidden="true" size={15} />
                    </button>
                  </section>
                </div>
                <div className="bottom-note">
                  <ShieldCheck aria-hidden="true" size={15} /> A private space for your everyday
                  money. Stored on this browser, not on a server.
                </div>
              </>
            )}
            {page === "transactions" && (
              <section className="panel all-transactions">
                <div className="transactions-toolbar">
                  <div className="search-field">
                    <Search aria-hidden="true" size={17} />
                    <input
                      aria-label="Search transactions"
                      placeholder="Search transactions…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <select
                    aria-label="Filter transaction type"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="all">All types</option>
                    <option value="expense">Expenses</option>
                    <option value="income">Income</option>
                  </select>
                  <select
                    aria-label="Filter category"
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                  >
                    <option value="all">All categories</option>
                    {categoryNames.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <div className="toolbar-spacer" />
                  <button
                    className="secondary"
                    onClick={() => setModal({ type: "import" })}
                  >
                    <Upload aria-hidden="true" size={16} /> Import CSV
                  </button>
                  <button
                    className="secondary icon-on-mobile"
                    onClick={exportCSV}
                    aria-label="Export all transactions as CSV"
                  >
                    <Download aria-hidden="true" size={16} />
                    <span>Export all</span>
                  </button>
                </div>
                <TransactionList
                  list={sorted.filter(
                    (t) =>
                      (filter === "all" || t.type === filter) &&
                      (categoryFilter === "all" ||
                        t.category === categoryFilter) &&
                      `${t.description} ${t.category} ${t.note}`
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                  )}
                  fmt={fmt}
                  onEdit={editTransaction}
                  full
                />
                <div className="table-footer">
                  Showing {monthName}. CSV exports include all months.
                </div>
              </section>
            )}
            {page === "trends" && (
              <Trends
                transactions={ledger.transactions}
                month={month}
                span={trendSpan}
                onSpan={setTrendSpan}
                fmt={fmt}
                onCategory={(name) => {
                  jumpTransactions();
                  setCategoryFilter(name);
                }}
              />
            )}
            {page === "savings" && (
              <Savings
                transactions={ledger.transactions}
                month={month}
                monthName={monthName}
                plan={savingsPlanOf(ledger)}
                currency={ledger.currency}
                fmt={fmt}
                onEdit={() => setModal({ type: "savings" })}
              />
            )}
            {page === "budgets" && (
              <>
                <section
                  className={`budget-summary ${hasLongValues || fmt(budgetTotal).length > 12 ? "has-long-values" : ""}`}
                >
                  <div>
                    <span>Total planned</span>
                    <strong>{fmt(budgetTotal)}</strong>
                  </div>
                  <div>
                    <span>Total expenses</span>
                    <strong>{fmt(stats.spending)}</strong>
                  </div>
                  <div>
                    <span>Within budgeted categories</span>
                    <strong>
                      {fmt(
                        Object.keys(budget).reduce(
                          (s, c) =>
                            s + (spending.find((x) => x[0] === c)?.[1] || 0),
                          0,
                        ),
                      )}
                    </strong>
                  </div>
                  <div
                    className={
                      budgetTotal && stats.spending > budgetTotal
                        ? "budget-over-total"
                        : "budget-left-total"
                    }
                  >
                    <span>
                      {budgetTotal
                        ? stats.spending > budgetTotal
                          ? "Monthly budget over"
                          : "Monthly budget left"
                        : "Monthly budget"}
                    </span>
                    <strong>
                      {budgetTotal
                        ? fmt(Math.abs(budgetTotal - stats.spending))
                        : "Not set"}
                    </strong>
                  </div>
                </section>
                <div className="budget-cards">
                  {expenseNames.slice().sort((a, b) =>
                    Number(!!budget[b]) - Number(!!budget[a])
                  ).map((category) => (
                    <section className="panel budget-category" key={category}>
                      <div className="budget-category-top">
                        <CategoryIcon category={category} />
                        <button
                          className="icon-button"
                          aria-label={`Edit ${category} budget`}
                          onClick={() => setModal({ type: "budget", category })}
                        >
                          <Pencil aria-hidden="true" size={15} />
                        </button>
                      </div>
                      <BudgetMeter
                        category={category}
                        limit={budget[category] || 0}
                        spent={
                          spending.find((x) => x[0] === category)?.[1] || 0
                        }
                        fmt={fmt}
                      />
                    </section>
                  ))}
                </div>
                <p className="helper">
                  Budgets apply to {monthName} only. Every expense counts toward
                  spending, even without a category budget.
                </p>
              </>
            )}
            {page === "settings" && (
              <div className="settings-grid">
                <section className="panel settings-panel">
                  <div className="section-icon">
                    <Settings aria-hidden="true" size={22} />
                  </div>
                  <h2>A ledger that feels like yours</h2>
                  <p>Choose how your amounts appear.</p>
                  <label className="field">
                    Currency
                    <select
                      value={pendingCurrency ?? ledger.currency}
                      aria-busy={pendingCurrency !== null}
                      onChange={(e) => chooseCurrency(e.target.value)}
                    >
                      {currencyChoices.map(([code, name]) => (
                        <option key={code} value={code}>{code} — {name}</option>
                      ))}
                    </select>
                  </label>
                  <p className="helper">
                    {pendingCurrency !== null && "Saving currency… "}
                    A single currency per ledger. Changing this changes the
                    label, not the amounts; there is no currency conversion.
                  </p>
                  <hr />
                  <CategoryManager
                    ledger={ledger}
                    epoch={ledgerEpoch(store, store.mode)}
                    onSave={async (next, categoryMove, reviewed, reviewedEpoch) => {
                      const mode = store.mode;
                      let previousMoves;
                      const saved = await persist(store, {
                        categoryMove,
                        mutateLatest: (latest) => {
                          assertCategoryReview(latest[mode], reviewed, ledgerEpoch(latest, mode), reviewedEpoch);
                          previousMoves = categoryMoves(latest, mode);
                          return { ...latest, mode, [mode]: next };
                        },
                      });
                      if (!saved) return false;
                      const after = saved[mode], epoch = ledgerEpoch(saved, mode);
                      notify("Categories updated", false, categoryMove?.remove ? {
                        label: "Undo",
                        text: `Merged “${categoryMove.from}” into “${categoryMove.to}”`,
                        run: async () => {
                          const undone = await persist(storeRef.current, {
                            categoryUndo: { mode, expectedMoves: categoryMoves(saved, mode), previousMoves },
                            mutateLatest: (latest) => {
                              assertLedgerEpoch(latest, mode, epoch);
                              return { ...latest, mode: storeRef.current.mode,
                                [mode]: undoCategoryRemoval(latest[mode], reviewed, after, categoryMove.from, categoryMove.to) };
                            },
                          });
                          if (undone) notify("Category merge undone. Original transactions and budgets restored.");
                          return Boolean(undone);
                        },
                      } : undefined, saved);
                      return saved;
                    }}
                  />
                  <hr />
                  <h3>
                    {demo
                      ? "Ready for your own numbers?"
                      : "A little inspiration?"}
                  </h3>
                  <p>
                    {demo
                      ? "Start an empty personal ledger, separate from the demo."
                      : "Explore the sample ledger. Your own data stays untouched."}
                  </p>
                  <button
                    className="secondary"
                    onClick={() => switchMode(demo ? "personal" : "demo")}
                  >
                    {demo ? "Start my own ledger" : "Explore demo data"}{" "}
                    <ArrowRight aria-hidden="true" size={16} />
                  </button>
                </section>
                <section className="panel settings-panel">
                  <div className="section-icon">
                    <ShieldCheck aria-hidden="true" size={22} />
                  </div>
                  <h2>Your data belongs to you</h2>
                  <p>
                    Everything is saved in this browser on this device. There is
                    no account, bank connection, or cloud sync. Clearing browser
                    data removes your ledger.
                  </p>
                  <div className="setting-action">
                    <div>
                      <strong>Back up your ledger</strong>
                      <span>
                        All transactions, budgets, and preferences. Check that
                        the file was saved before clearing or replacing data.
                      </span>
                    </div>
                    <button className="secondary" onClick={backup}>
                      <Download aria-hidden="true" size={16} /> Backup
                    </button>
                  </div>
                  <div className="setting-action">
                    <div>
                      <strong>Restore a backup</strong>
                      <span>
                        Replace this ledger with a Pocket JSON backup.
                      </span>
                    </div>
                    <label className="secondary file-button">
                      <Upload aria-hidden="true" size={16} /> Restore
                      <input
                        type="file"
                        accept=".json,application/json"
                        onChange={(e) => {
                          restore(e.target.files[0]);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                  <div className="setting-action">
                    <div>
                      <strong>Take your transactions with you</strong>
                      <span>A CSV for spreadsheets or another app.</span>
                    </div>
                    <button className="secondary" onClick={exportCSV}>
                      <FileSpreadsheet aria-hidden="true" size={16} /> CSV
                    </button>
                  </div>
                  <div className="danger-zone">
                    <strong>Clear {demo ? "demo" : "personal"} ledger</strong>
                    <p>Removes all transactions and budgets in this ledger.</p>
                    <button
                      className="danger-button"
                      onClick={() =>
                        setModal({ type: "clear", original: store })
                      }
                    >
                      <Trash2 aria-hidden="true" size={15} /> Clear ledger
                    </button>
                  </div>
                </section>
                <div className="settings-tip">
                  <CircleHelp aria-hidden="true" size={20} />
                  <p>
                    Using another phone or browser? Download a backup here, then
                    restore it there to move your ledger.
                  </p>
                </div>
              </div>
            )}
          </main>
          <footer className="page-footer">
            <span>pocket. <span>A little clarity goes a long way.</span></span>
            <span>Made for your everyday.</span>
          </footer>
        </div>
        <section
          className="notification-stack"
          aria-label="Notifications and Undo"
          ref={notificationStack}
          data-active={Boolean(
            (notice && !(modal && notice.error)) ||
              (!modal && activeUndo.length),
          )}
        >
          <div className="sr-only" role="status" aria-atomic="true">
            {downloadSpeech}
          </div>
          <div className="sr-only" role="status" aria-atomic="true">
            {currencySpeech?.text ?? ""}
          </div>
          {notice && !(modal && notice.error) && (
            <div
              key={notice.id}
              data-download-request={
                notice.kind === "download" ? notice.id : undefined
              }
              className={`toast ${notice.error ? "toast-error" : ""}`}
              role={
                notice.error
                  ? "alert"
                  : ["download", "currency"].includes(notice.kind)
                    ? undefined
                    : "status"
              }
            >
              {notice.error || notice.kind === "undo-reset" ? (
                <CircleHelp aria-hidden="true" size={18} />
              ) : notice.kind === "download" ? (
                <Download aria-hidden="true" size={18} />
              ) : (
                <Check aria-hidden="true" size={18} />
              )}
              <span>
                {notice.kind === "download" && (
                  <span className="download-request-number">
                    Request {notice.requestNumber}
                  </span>
                )}
                {notice.kind === "currency" && pendingCurrencyText ? pendingCurrencyText : notice.text}
              </span>
              <button
                aria-label="Dismiss notification"
                onClick={() => setNotice(null)}
              >
                <X aria-hidden="true" size={15} />
              </button>
            </div>
          )}
          {!modal && activeUndo.length > 1 && (
            <button
              type="button"
              className="undo-history-toggle"
              aria-expanded={undoExpanded}
              aria-controls="undo-action-list"
              onClick={() => setUndoExpanded((current) => !current)}
            >
              {undoExpanded
                ? "Show latest only"
                : `Show ${activeUndo.length - 1} earlier Undo ${activeUndo.length === 2 ? "action" : "actions"}`}
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          )}
          {!modal && (
            <div
              className="undo-action-list"
              id="undo-action-list"
              ref={undoList}
              role="group"
              aria-label="Undo actions"
              onFocusCapture={(event) => revealUndoFocus(event.target)}
            >
              {activeUndo
                .slice(0, undoExpanded ? activeUndo.length : 1)
                .map((action, index) => (
                  <div
                    className="toast toast-undo"
                    role={index === 0 ? "status" : undefined}
                    key={action.id}
                    data-undo-id={action.id}
                  >
                    <Check aria-hidden="true" size={18} />
                    <span className="undo-message" title={action.text}>
                      {action.text}
                    </span>
                    <button
                      className="undo-button"
                      aria-disabled={undoBusy}
                      aria-label={`Undo ${action.text}`}
                      onClick={() => runUndo(action)}
                    >
                      {action.label}
                    </button>
                    <button
                      className="undo-dismiss"
                      aria-label={`Dismiss undo: ${action.text}`}
                      onClick={() => removeUndoAction(action.id)}
                    >
                      <X aria-hidden="true" size={15} />
                    </button>
                  </div>
                ))}
            </div>
          )}
        </section>
        <nav className="mobile-nav" aria-label="Mobile navigation">
          {navItems.map(([key, label, Icon, short]) => (
            <button
              key={key}
              className={page === key ? "active" : ""}
              onClick={() => setPage(key)}
              aria-current={page === key ? "page" : undefined}
            >
              <Icon aria-hidden="true" size={21} />
              <span className={short ? "nav-label-long" : undefined}>{label}</span>
              {short && <span className="nav-label-short">{short}</span>}
            </button>
          ))}
        </nav>
        {modal?.type === "transaction" && (
          <TransactionModal
            key={modal.id}
            transaction={modal.transaction}
            selectedMonth={month}
            currency={ledger.currency}
            epoch={ledgerEpoch(store, store.mode)}
            categoryNames={categoryNames}
            categoryOptions={{
              income: categoriesForType(ledger, "income"),
              expense: categoriesForType(ledger, "expense"),
            }}
            onClose={() => setModal(null)}
            onSave={saveTransaction}
            onDelete={removeTransaction}
          />
        )}
        {modal?.type === "budget" && (
          <BudgetModal
            key={modal.id}
            budget={budget}
            categoryNames={expenseNames}
            previousBudget={
              ledger.budgets[
                (() => {
                  const d = new Date(month + "-01T12:00:00");
                  d.setMonth(d.getMonth() - 1);
                  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
                })()
              ] || {}
            }
            currency={ledger.currency}
            category={modal.category}
            monthName={monthName}
            onClose={() => setModal(null)}
            onSave={async (next, original) => {
              if (JSON.stringify(budget) !== JSON.stringify(original)) {
                notify(
                  "This budget changed in another tab. Reopen it before saving.",
                  true,
                );
                return;
              }
              if (
                await update(
                  { ...ledger, budgets: { ...ledger.budgets, [month]: next } },
                  "Monthly budgets saved",
                )
              )
                setModal(null);
            }}
          />
        )}
        {modal?.type === "savings" && (
          <SavingsPlanModal
            key={modal.id}
            plan={savingsPlanOf(ledger)}
            onClose={() => setModal(null)}
            onSave={async (next, original) => {
              if (JSON.stringify(savingsPlanOf(ledger)) !== JSON.stringify(original)) {
                notify("The savings plan changed in another tab. Reopen it before saving.", true);
                return;
              }
              if (await update({ ...ledger, savingsPlan: next }, "Savings plan saved"))
                setModal(null);
            }}
          />
        )}
        {modal?.type === "import" && (
          <ImportModal
            key={modal.id}
            currency={ledger.currency}
            reviewVersion={storageSnapshot.reviewVersions[store.mode]}
            existing={ledger.transactions}
            categoryNames={categoryNames}
            onClose={() => setModal(null)}
            onImport={async (transactions, duplicateOverrides, reviewedCurrency, reviewedVersion) => {
              const mode = store.mode;
              if (
                await mutateLatestLedger(mode, (target, latest, snapshot) => {
                  // Resync the review even when its storage event is still
                  // queued. The guarded append below leaves storage untouched.
                  if (target.currency !== reviewedCurrency)
                    setStore({ ...latest, mode: storeRef.current.mode });
                  return appendConfirmedImport(target, transactions, reviewedCurrency, duplicateOverrides,
                    { reviewed: reviewedVersion, current: snapshot.reviewVersions[mode] });
                })
              ) {
                if (transactions.length)
                  setMonth(
                    transactions
                      .map((t) => t.date)
                      .sort()
                      .at(-1)
                      .slice(0, 7),
                  );
                setModal(null);
                notify(
                  `${transactions.length} ${transactions.length === 1 ? "transaction" : "transactions"} imported`,
                  false,
                  {
                    label: "Undo",
                    run: async () => {
                      if (
                        await mutateLatestLedger(mode, (target) =>
                          undoImport(target, transactions),
                        )
                      ) {
                        notify(
                          "Import undone. Other transactions are unchanged.",
                        );
                        return true;
                      }
                      return false;
                    },
                  },
                );
              }
            }}
          />
        )}
        {["clear", "restore"].includes(modal?.type) && (
          <Modal
            key={modal.id}
            title={
              modal.type === "clear"
                ? "Start with a clean slate?"
                : "Replace this ledger?"
            }
            onClose={() => setModal(null)}
          >
            <p className="modal-description">
              {modal.type === "clear"
                ? "This removes all transactions and budgets from your current ledger. Your other ledger is not affected."
                : "The backup will replace all transactions, budgets, and currency settings in your current ledger."}{" "}
              Save and check a backup first if you want to keep your current
              data.
            </p>
            <div className="modal-actions">
              <button className="secondary" onClick={backup}>
                <Download aria-hidden="true" size={16} /> Back up first
              </button>
              <LedgerReplacementButton
                onConfirm={async () => {
                  if (
                    await update(
                      modal.type === "clear"
                        ? { ...emptyLedger(), currency: ledger.currency }
                        : modal.data,
                      modal.type === "clear"
                        ? "Ledger cleared"
                        : "Backup restored",
                      store.recovery && modal.type === "restore"
                        ? { recoverRaw: store.recovery.raw }
                        : {
                            replaceMode: store.mode,
                            baseOverride: modal.original || store,
                          },
                    )
                  ) {
                    setUndoActions((current) =>
                      current.filter((action) => action.mode !== store.mode),
                    );
                    setMonth(
                      modal.type === "restore" && modal.data.transactions.length
                        ? modal.data.transactions
                            .map((t) => t.date)
                            .sort()
                            .at(-1)
                            .slice(0, 7)
                        : monthKey(),
                    );
                    // The replacement finished. Move to its result rather than
                    // the destructive opener, where a second Enter reopens it.
                    modalFocus.current = mainArea.current?.querySelector("h1");
                    setModal(null);
                    return true;
                  }
                  return false;
                }}
              >
                {modal.type === "clear"
                  ? "Clear ledger"
                  : "Replace and restore"}
              </LedgerReplacementButton>
            </div>
          </Modal>
        )}
      </div>
    </DialogFocus.Provider>
  );
}
function LedgerReplacementButton({ onConfirm, children }) {
  const submitted = useRef(false);
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="danger-button filled"
      disabled={busy}
      aria-busy={busy}
      onClick={async () => {
        // Claim synchronously: React may not disable the button before another
        // activation arrives. A successful confirmation stays consumed until
        // its dialog unmounts; a rejected write can be retried.
        if (submitted.current) return;
        submitted.current = true;
        setBusy(true);
        let saved = false;
        try {
          saved = Boolean(await onConfirm());
        } finally {
          if (!saved) {
            submitted.current = false;
            setBusy(false);
          }
        }
      }}
    >
      {children}
    </button>
  );
}
function CategoryManager({ ledger, epoch, onSave }) {
  const [name, setName] = useState(""),
    [type, setType] = useState("expense"),
    [editing, setEditing] = useState(null),
    [replacement, setReplacement] = useState("Other"),
    [error, setError] = useState("");
  const names = categoryList(ledger);
  async function apply(action, categoryMove) {
    try {
      setError("");
      if (await onSave(action(), categoryMove, editing?.reviewed || ledger, editing?.epoch || epoch)) {
        setName("");
        setEditing(null);
      }
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <div className="category-manager">
      <h3>Your categories</h3>
      <p>
        Add, rename, or remove categories. Renaming updates existing
        transactions, budgets, and recurring items; removing moves them to a
        category you choose.
      </p>
      <form
        className="category-add"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          apply(() => addCategory(ledger, name, type));
        }}
      >
        <input
          aria-label="New category name"
          placeholder="New category name"
          maxLength="40"
          value={editing ? "" : name}
          onChange={(e) => {
            setEditing(null);
            setName(e.target.value);
          }}
        />
        <select
          aria-label="New category type"
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          <option value="expense">Expense</option>
          <option value="income">Income</option>
        </select>
        <button className="secondary" type="submit">
          <Plus aria-hidden="true" size={16} />
          Add
        </button>
      </form>
      <div className="managed-categories">
        {names.map((c) => (
          <div className="managed-category" key={c}>
            {editing?.old === c ? (
              <div className="category-editor">
                {editing.remove ? (
                  <>
                    <p>Move all “{c}” transactions, budgets, and recurring items to:</p>
                    <select
                      aria-label="Replacement category"
                      value={replacement}
                      onChange={(e) => setReplacement(e.target.value)}
                    >
                      {categoryReplacements(ledger, c).map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </>
                ) : (
                  <input
                    autoFocus
                    aria-label={`Rename ${c}`}
                    maxLength="40"
                    value={editing.name}
                    onChange={(e) =>
                      setEditing({ ...editing, name: e.target.value })
                    }
                  />
                )}
                <div>
                  <button
                    className="secondary"
                    onClick={() => setEditing(null)}
                  >
                    Cancel
                  </button>
                  <button
                    className={editing.remove ? "danger-button" : "primary"}
                    onClick={() =>
                      apply(
                        () =>
                          changeCategory(
                            editing.reviewed,
                            c,
                            editing.remove ? replacement : editing.name,
                            { remove: editing.remove },
                          ),
                        {
                          from: c,
                          remove: editing.remove,
                          to: editing.remove
                            ? replacement
                            : editing.name.trim(),
                        },
                      )
                    }
                  >
                    {editing.remove ? "Move and delete" : "Save name"}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <span>
                  <CategoryIcon category={c} />
                  {c}
                </span>
                {c === "Other" ? (
                  <small>Fallback</small>
                ) : (
                  <div>
                    <button
                      className="icon-button"
                      aria-label={`Rename ${c}`}
                      onClick={() => {
                        setEditing({ old: c, name: c, reviewed: ledger, epoch });
                        setError("");
                      }}
                    >
                      <Pencil aria-hidden="true" size={15} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label={`Delete category ${c}`}
                      onClick={() => {
                        setEditing({ old: c, remove: true, reviewed: ledger, epoch });
                        setReplacement("Other");
                        setError("");
                      }}
                    >
                      <Trash2 aria-hidden="true" size={15} />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
function Stat({ label, value, icon: Icon, tone, foot }) {
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span>{label}</span>
        <span className={`stat-icon ${tone}`}>
          <Icon aria-hidden="true" size={17} />
        </span>
      </div>
      <div className="stat-value">{value}</div>
      <div className="stat-foot">{foot}</div>
    </div>
  );
}
function CategoryIcon({ category }) {
  const Icon = categoryIcons[category] || Ellipsis;
  return (
    <span
      className={`category-icon category-${categories.indexOf(category) % 6}`}
    >
      <Icon aria-hidden="true" size={18} />
    </span>
  );
}
function TransactionList({ list, fmt, onEdit, full = false }) {
  const EmptyHeading = full ? "h2" : "h3";
  return (
    <>
      {list.length ? (
        <div className="transaction-table">
          <div className="transaction-table-header">
            <span>Transaction</span>
            <span>Category</span>
            <span>Date</span>
            <span>Amount</span>
          </div>
          {list.map((t) => (
            <button
              className="transaction-row"
              key={t.id}
              onClick={() => onEdit(t)}
            >
              <span className="transaction-name">
                <span className="sr-only">Edit </span>
                <CategoryIcon category={t.category} />
                <span>
                  <strong>{t.description}</strong>
                  <small>
                    <span className="mobile-date">{new Date(t.date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })} · </span>
                    {t.type === "income" ? "Income" : "Expense"}
                    <span className="mobile-category"> · {t.category}</span>
                  </small>
                </span>
              </span>
              <span className="transaction-category">{t.category}</span>
              <span className="transaction-date">
                {new Date(t.date + "T12:00:00").toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })}
              </span>
              <strong
                className={`transaction-amount ${t.type === "income" ? "income" : ""}`}
              >
                {t.type === "income" ? "+" : "−"}
                {fmt(t.amount)}
              </strong>
            </button>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <span>
            <Inbox aria-hidden="true" size={30} />
          </span>
          <EmptyHeading className="empty-title">
            {full
              ? "No matching transactions"
              : "A fresh start looks good on you."}
          </EmptyHeading>
          <p>
            {full
              ? "Try another month or filter, or add a transaction."
              : "Add your income or an everyday expense to begin."}
          </p>
        </div>
      )}
    </>
  );
}
const budgetDisplay = (value, currency) =>
  typeof value === "number"
    ? new Intl.NumberFormat("en-US", {
        maximumFractionDigits: currency === "VND" ? 0 : 2,
      }).format(value)
    : (value ?? "");
// Regroup thousands as the user types, keeping the caret after the same digit.
// The DOM is updated first so React does not move the caret to the end.
function groupAmountField(e, previous, currency) {
  const input = e.target,
    inputType = e.nativeEvent?.inputType ?? "",
    deletion = {
      deleteContentForward: "forward",
      deleteContentBackward: "backward",
    }[inputType],
    { text, caret } = formatAmountInput(
      previous,
      input.value,
      input.selectionStart ?? input.value.length,
      currency,
      deletion || undefined,
    );
  if (text !== input.value) {
    input.value = text;
    input.setSelectionRange(caret, caret);
  }
  return text;
}
const currencyChoices = [
  ["VND", "Vietnamese đồng"],
  ["USD", "US dollar"],
  ["EUR", "Euro"],
  ["GBP", "British pound"],
];
function RecurringPanel({ rules, today, fmt, busy, onApply, onStop }) {
  const due = rules.flatMap((r) => dueDates(r, today).map((date) => ({ ruleId: r.id, date })));
  const more = (r) => dueDates(r, today, 61).length > 60,
    anyMore = rules.some(more);
  const ordered = [...rules].sort((a, b) =>
    (a.next ?? "9999").localeCompare(b.next ?? "9999"),
  );
  const label = (d) =>
    new Date(d + "T12:00:00").toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  return (
    <section className="panel recurring-panel" aria-labelledby="recurring-title">
      <div className="panel-heading">
        <div>
          <h2 id="recurring-title">Recurring</h2>
          <p>
            {due.length
              ? `${due.length}${anyMore ? "+" : ""} due. Nothing is added until you choose.`
              : "Nothing due right now."}
          </p>
        </div>
        {due.length > 1 || anyMore ? (
          <button className="secondary" disabled={busy} onClick={() => onApply(due)}>
            <Check aria-hidden="true" size={15} />
            Add {anyMore ? "next" : "all"} {due.length}
          </button>
        ) : (
          <span className="round-icon">
            <Repeat aria-hidden="true" size={17} />
          </span>
        )}
      </div>
      <ul className="recurring-list">
        {ordered.map((r) => {
          const count = dueDates(r, today).length,
            item = [{ ruleId: r.id, date: r.next }];
          return (
            <li key={r.id} className={count ? "due" : ""}>
              <span className="recurring-name">
                <CategoryIcon category={r.category} />
                <span>
                  <strong>{r.description}</strong>
                  <span>
                    {frequencies[r.frequency]} ·{" "}
                    {r.next === null
                      ? "Ended"
                      : count
                        ? `Due ${label(r.next)}${count > 1 ? ` (${count}${more(r) ? "+" : ""} due)` : ""}`
                        : `Next ${label(r.next)}`}
                  </span>
                </span>
              </span>
              <strong className={`transaction-amount ${r.type === "income" ? "income" : ""}`}>
                {r.type === "income" ? "+" : "−"}
                {fmt(r.amount)}
              </strong>
              <span className="recurring-actions">
                {count > 0 && (
                  <>
                    <button
                      className="primary"
                      disabled={busy}
                      aria-label={`Add ${r.description} for ${label(r.next)}`}
                      onClick={() => onApply(item)}
                    >
                      Add
                    </button>
                    <button
                      className="secondary"
                      disabled={busy}
                      aria-label={`Skip ${r.description} for ${label(r.next)}`}
                      onClick={() => onApply(item, true)}
                    >
                      Skip
                    </button>
                  </>
                )}
                <button
                  className="icon-button"
                  disabled={busy}
                  aria-label={`Stop repeating ${r.description}`}
                  title="Stop repeating"
                  onClick={() => onStop(r)}
                >
                  <Trash2 aria-hidden="true" size={15} />
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
function BudgetMeter({ category, limit, spent, fmt }) {
  const percent = limit ? (spent / limit) * 100 : 0;
  return (
    <div className="budget-meter">
      <div className="budget-label">
        <strong>{category}</strong>
        <span className="money-amount">
          {limit ? `${Math.round(percent)}%` : "No limit yet"}
        </span>
      </div>
      <div className={`progress-track ${percent > 100 ? "over" : ""}`}>
        <span style={{ width: `${Math.min(percent, 100)}%` }} />
      </div>
      <div className="budget-values">
        <span>
          <span className="money-amount">{fmt(spent)}</span> <span>spent</span>
        </span>
        <span>
          {limit ? (
            <>
              of <span className="money-amount">{fmt(limit)}</span>
            </>
          ) : (
            "Set a budget"
          )}
        </span>
      </div>
      {!!limit && (
        <div className={percent > 100 ? "over-budget" : "budget-left"}>
          <span className="money-amount">{fmt(Math.abs(limit - spent))}</span>{" "}
          {percent > 100 ? "over budget" : "left"}
        </div>
      )}
    </div>
  );
}
function Cashflow({ transactions, month, monthName, fmt }) {
  if (!transactions.length)
    return (
      <div className="empty-state chart-empty">
        <ChartNoAxesCombined aria-hidden="true" size={32} />
        <h3>Your story starts here.</h3>
        <p>Add income or an expense to see your monthly rhythm.</p>
      </div>
    );
  const days = new Date(
      Number(month.slice(0, 4)),
      Number(month.slice(5)),
      0,
    ).getDate(),
    weeks = Array.from({ length: Math.ceil(days / 7) }, () => ({
      income: 0,
      expense: 0,
    }));
  for (const t of transactions)
    weeks[Math.floor((Number(t.date.slice(-2)) - 1) / 7)][t.type] += t.amount;
  const max = Math.max(...weeks.flatMap((w) => [w.income, w.expense]), 1);
  return (
    <>
      {/* The visible table below is the single accessible source of amounts. */}
      <div className="cashflow-chart" aria-hidden="true">
        <div className="chart-axis" aria-hidden="true">
          {[1, 0.75, 0.5, 0.25, 0].map((x) => (
            <span key={x}>{fmt(max * x, true)}</span>
          ))}
        </div>
        <div className="chart-plot">
          <div className="grid-lines" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((x) => (
              <i key={x} />
            ))}
          </div>
          <div className="bar-groups">
            {weeks.map((w, i) => (
              <div className="bar-group" key={i}>
                <div className="bars">
                  {["income", "expense"].map((type) => (
                    <div
                      className={`chart-bar ${type}`}
                      key={type}
                      style={{
                        height: `${(w[type] / max) * 100}%`,
                        minHeight: w[type] ? 3 : 0,
                      }}
                    >
                      <span className="bar-tooltip">
                        Week {i + 1} {type}
                        <strong>{fmt(w[type])}</strong>
                      </span>
                    </div>
                  ))}
                </div>
                <span className="bar-label">
                  {i * 7 + 1}–{Math.min((i + 1) * 7, days)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="cashflow-data">
        <table className="cashflow-table">
          <caption>Weekly amounts · {monthName}</caption>
          <thead>
            <tr>
              <th scope="col">Days</th>
              <th scope="col">Income</th>
              <th scope="col">Expenses</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((w, i) => (
              <tr key={i}>
                <th scope="row">
                  {i * 7 + 1}–{Math.min((i + 1) * 7, days)}
                </th>
                <td>{fmt(w.income)}</td>
                <td>{fmt(w.expense)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
const monthLabel = (month, long = false) =>
  new Date(month + "-01T12:00:00").toLocaleDateString(
    "en-US",
    long === "short"
      ? { month: "short", year: "numeric" }
      : long
        ? { month: "long", year: "numeric" }
        : { month: "short" },
  );
function Trends({ transactions, month, span, onSpan, fmt, onCategory }) {
  const months = monthsEnding(month, span),
    rows = monthlyTrend(transactions, months),
    summary = trendSummary(rows),
    comparison = categoryComparison(transactions, month, months.slice(0, -1)),
    earlier = trackedRows(rows.slice(0, -1)),
    current = rows.at(-1),
    max = Math.max(...rows.flatMap((r) => [r.income, r.spending]), 1),
    range = `${monthLabel(months[0], true)} – ${monthLabel(month, true)}`,
    inProgress = month === monthKey(),
    tracked = `Averaged over ${summary.months} tracked month${summary.months === 1 ? "" : "s"}`;
  const usualSpending = earlier.length
    ? earlier.reduce((sum, r) => sum + r.spending, 0) / earlier.length
    : 0;
  const spendingChange = usualSpending
    ? Math.round(((current.spending - usualSpending) / usualSpending) * 100)
    : null;
  const toggle = (
    <div className="span-toggle" role="group" aria-label="Trend period">
      {[6, 12].map((n) => (
        <button
          key={n}
          aria-pressed={span === n}
          className={span === n ? "active" : ""}
          onClick={() => onSpan(n)}
        >
          {n} months
        </button>
      ))}
    </div>
  );
  if (!summary.months)
    return (
      <section className="panel trends-empty">
        <div className="panel-heading">
          <div>
            <h2>Month by month</h2>
            <p>{range}</p>
          </div>
          {toggle}
        </div>
        <div className="empty-state chart-empty">
          <ChartLine aria-hidden="true" size={32} />
          <h3>No trends yet.</h3>
          <p>
            Record transactions in this period, or pick a later month, to see
            how your months compare.
          </p>
        </div>
      </section>
    );
  return (
    <>
      <section className="stats-grid trends-stats" aria-label="Period summary">
        <div className="stat-card balance-card">
          <div className="stat-top">
            <span>{summary.saved < 0 ? "Overspent in this period" : "Saved in this period"}</span>
            <Wallet aria-hidden="true" size={19} />
          </div>
          <div className="stat-value">{fmt(Math.abs(summary.saved))}</div>
          <div className="stat-foot">Income minus expenses · {summary.months} mo</div>
        </div>
        <Stat
          label="Average money in"
          value={fmt(summary.averageIncome)}
          icon={ArrowDownLeft}
          tone="green"
          foot={tracked}
        />
        <Stat
          label="Average money out"
          value={fmt(summary.averageSpending)}
          icon={ArrowUpRight}
          tone="orange"
          foot={tracked}
        />
        <Stat
          label="Savings rate"
          value={summary.rate === null ? "—" : `${summary.rate}%`}
          icon={TrendingUp}
          tone="blue"
          foot={summary.rate === null ? "Add income to see your rate" : "Of income in this period"}
        />
      </section>
      <div className="trends-grid">
        <section className="panel trend-panel">
          <div className="panel-heading">
            <div>
              <h2>Month by month</h2>
              <p>{range}</p>
            </div>
            {toggle}
          </div>
          <div className="chart-legend trend-legend">
            <span>
              <i className="in" />
              Income
            </span>
            <span>
              <i className="out" />
              Expenses
            </span>
          </div>
          {/* The visible table below is the single accessible source of amounts. */}
          <div className={`cashflow-chart trend-chart span-${span}`} aria-hidden="true">
            <div className="chart-axis">
              {[1, 0.75, 0.5, 0.25, 0].map((x) => (
                <span key={x}>{fmt(max * x, true)}</span>
              ))}
            </div>
            <div className="chart-plot">
              <div className="grid-lines">
                {[0, 1, 2, 3, 4].map((x) => (
                  <i key={x} />
                ))}
              </div>
              <div className="bar-groups">
                {rows.map((r) => (
                  <div className={`bar-group ${r.month === month ? "current" : ""}`} key={r.month}>
                    <div className="bars">
                      {[
                        ["income", r.income],
                        ["expense", r.spending],
                      ].map(([type, value]) => (
                        <div
                          className={`chart-bar ${type}`}
                          key={type}
                          style={{
                            height: `${(value / max) * 100}%`,
                            minHeight: value ? 3 : 0,
                          }}
                        >
                          <span className="bar-tooltip">
                            {monthLabel(r.month, true)} {type}
                            <strong>{fmt(value)}</strong>
                          </span>
                        </div>
                      ))}
                    </div>
                    <span className="bar-label">{monthLabel(r.month)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="cashflow-data">
            <table className="cashflow-table trend-table">
              <caption>Monthly amounts · {range}</caption>
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Income</th>
                  <th scope="col">Expenses</th>
                  <th scope="col">Left</th>
                </tr>
              </thead>
              <tbody>
                {trackedRows(rows).reverse().map((r) => (
                  <tr key={r.month}>
                    <th scope="row">{monthLabel(r.month, "short")}</th>
                    <td>{fmt(r.income)}</td>
                    <td>{fmt(r.spending)}</td>
                    <td className={r.balance < 0 ? "negative" : undefined}>
                      {fmt(r.balance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="chart-bottom">
            <span>
              <span className="tiny-icon" aria-hidden="true">
                {spendingChange > 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
              </span>
              {spendingChange === null
                ? "Keep tracking to compare months."
                : spendingChange === 0
                  ? `${inProgress ? "Spending so far" : "Spending"} matches your monthly average.`
                  : `${inProgress ? "Spending so far" : "Spending"} is ${Math.abs(spendingChange)}% ${spendingChange > 0 ? "above" : "below"} your monthly average.`}
            </span>
          </div>
        </section>
        <section className="panel compare-panel">
          <div className="panel-heading">
            <div>
              <h2>Compared with your usual</h2>
              <p>
                {monthLabel(month, true)}
                {inProgress ? " so far" : ""} vs. the average of
                {comparison.baselineMonths
                  ? ` the ${comparison.baselineMonths} earlier tracked month${comparison.baselineMonths === 1 ? "" : "s"}`
                  : " earlier months"}
                .
              </p>
            </div>
          </div>
          {comparison.rows.length ? (
            <table className="compare-table">
              <caption className="sr-only">
                Spending by category compared with the monthly average
              </caption>
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col">This month</th>
                  <th scope="col">Average</th>
                </tr>
              </thead>
              <tbody>
                {comparison.rows.map((r) => (
                  <tr key={r.category}>
                    <th scope="row">
                      <button
                        className="compare-category"
                        onClick={() => onCategory(r.category)}
                        aria-label={`${r.category}: show ${monthLabel(month, true)} transactions`}
                      >
                        <CategoryIcon category={r.category} />
                        <span>{r.category}</span>
                      </button>
                    </th>
                    <td>
                      {fmt(r.current)}
                      {r.change !== null && r.change !== 0 && (
                        <span className={`change ${r.change > 0 ? "up" : "down"}`}>
                          {r.change > 0 ? (
                            <ArrowUpRight aria-hidden="true" size={13} />
                          ) : (
                            <ArrowDownLeft aria-hidden="true" size={13} />
                          )}
                          {r.change > 0 ? "+" : "−"}
                          {r.percent === null
                            ? fmt(Math.abs(r.change), true)
                            : `${Math.abs(r.percent)}%`}
                        </span>
                      )}
                    </td>
                    <td>{r.average === null ? "—" : fmt(r.average)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="small-empty">
              <Inbox aria-hidden="true" size={28} />
              <p>No spending in this period yet.</p>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
function Donut({ spending, total, fmt }) {
  const grouped = [
    ...spending.slice(0, 3),
    ...(spending.length > 3
      ? [["Everything else", spending.slice(3).reduce((s, [, v]) => s + v, 0)]]
      : []),
  ];
  let offset = 0;
  return (
    <div
      className={`donut-wrap ${fmt(total).length > 12 ? "donut-long-total" : ""}`}
    >
      <svg
        viewBox="0 0 200 200"
        role="img"
        aria-label={`Total expenses ${fmt(total)}`}
      >
        <circle
          className="donut-bg"
          aria-hidden="true"
          cx="100"
          cy="100"
          r="77"
          fill="none"
          strokeWidth="21"
        />
        {grouped.map(([name, value], i) => {
          const dash = (value / (total || 1)) * 483.8;
          const old = offset;
          offset += dash;
          return (
            <circle
              key={name}
              className={`donut-segment c${i}`}
              aria-hidden="true"
              cx="100"
              cy="100"
              r="77"
              fill="none"
              strokeWidth="21"
              strokeDasharray={`${dash} ${483.8 - dash}`}
              strokeDashoffset={-old}
              transform="rotate(-90 100 100)"
            >
              <title>
                {name}: {fmt(value)}
              </title>
            </circle>
          );
        })}
      </svg>
      {/* The SVG names the total; only the category count adds new text. */}
      <div className="donut-center">
        <span aria-hidden="true">Total expenses</span>
        {fmt(total).length <= 12 && (
          <strong aria-hidden="true">{fmt(total)}</strong>
        )}
        <small>
          {spending.length} {spending.length === 1 ? "category" : "categories"}
        </small>
      </div>
      {fmt(total).length > 12 && (
        <strong aria-hidden="true" className="donut-exact-total money-amount">
          {fmt(total)}
        </strong>
      )}
    </div>
  );
}
function dialogControls(dialog) {
  return [
    ...dialog.querySelectorAll(
      'button, input, select, textarea, a[href], [tabindex], [contenteditable="true"], summary',
    ),
  ].filter(
    (control) =>
      control.tabIndex >= 0 &&
      !control.matches(":disabled") &&
      !control.closest("[hidden], [inert]") &&
      control.getClientRects().length > 0 &&
      getComputedStyle(control).visibility === "visible",
  );
}
function Modal({ title, children, onClose, wide = false, dirty = false, busy = false, onFocus, announcement, initialFocus, className = "" }) {
  const ref = useRef();
  const backdropPress = useRef(false);
  const context = React.useContext(DialogFocus);
  const focusTarget = context?.focus.current,
    feedback = context?.notice,
    feedbackRef = useRef();
  const [discard, setDiscard] = useState(false);
  const discardOrigin = useRef(null);
  const requestClose = () => {
    if (busy) return;
    if (!dirty) return onClose();
    if (!discard) {
      const node = document.activeElement;
      discardOrigin.current = {
        node,
        index: dialogControls(ref.current).indexOf(node),
      };
    }
    setDiscard(true);
  };
  useLayoutEffect(() => {
    if (discard) {
      ref.current.querySelector(".discard-prompt button")?.focus();
    } else if (discardOrigin.current) {
      // Draft controls remount after Keep editing. Restore the same tab stop
      // before paint instead of leaving focus on the removed prompt's button.
      const { node, index } = discardOrigin.current;
      const controls = dialogControls(ref.current);
      const target = controls.includes(node)
        ? node
        : controls[index] || controls[0];
      target?.focus();
      discardOrigin.current = null;
    }
  }, [discard]);
  useEffect(() => {
    if (feedback?.error) feedbackRef.current?.focus();
  }, [feedback]);
  useLayoutEffect(() => {
    const d = ref.current;
    const opener = focusTarget || document.activeElement;
    d.showModal();
    initialFocus?.current?.focus();
    return () => {
      d.close();
      // Finish the commit (including removed rows), then restore focus before
      // the browser can dispatch the next pointer/keyboard task. A timer can
      // leave BODY focused when a fast trailing click arrives after unmount.
      queueMicrotask(() => {
        if (document.querySelector("dialog[open]")) return;
        const candidates = [
          context?.focus.current,
          opener,
          ...document.querySelectorAll(
            ".heading-actions button,.nav-item.active,.mobile-nav .active",
          ),
        ];
        // A removed row needs a fallback. At phone widths the first active
        // navigation button is in the hidden desktop sidebar, so connected
        // alone does not mean focusable. Also handle a hidden/replaced opener.
        for (const target of candidates) {
          if (!(target instanceof HTMLElement) || !target.isConnected ||
              target.matches(":disabled") || target.closest("[hidden], [inert]") ||
              !target.getClientRects().length ||
              getComputedStyle(target).visibility !== "visible") continue;
          target.focus();
          if (document.activeElement === target) break;
        }
      });
    };
  }, []);
  useEffect(() => {
    const handler = (e) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? "wide" : ""} ${className}`}
      onFocus={onFocus}
      onPointerDownCapture={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        backdropPress.current = e.target === e.currentTarget && (
          e.clientX < r.left || e.clientX > r.right ||
          e.clientY < r.top || e.clientY > r.bottom
        );
      }}
      onPointerCancel={() => { backdropPress.current = false; }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          // Handle the key before Chrome's native close watcher. A second
          // native cancel in a rapid pair can be non-cancelable, so preventing
          // only the cancel event is too late to protect a reviewed draft.
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) {
            if (discard) setDiscard(false);
            else requestClose();
          }
          return;
        }
        if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey) return;
        const dialog = ref.current;
        // Native modal dialogs make the page inert but can still Tab into
        // browser chrome. Recompute the edges as import/discard controls change.
        const controls = dialogControls(dialog);
        const first = controls[0],
          last = controls.at(-1);
        if (!first) {
          e.preventDefault();
          return;
        }
        const active = dialog.ownerDocument.activeElement;
        if (
          active === (e.shiftKey ? first : last) ||
          !controls.includes(active)
        ) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }}
      onCancel={(e) => {
        // File inputs also emit a bubbling cancel event when their picker is
        // canceled (or the same file is reselected). Only close this dialog.
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        if (discard) setDiscard(false);
        else requestClose();
      }}
      onClose={(e) => {
        // Other platform close requests can also be non-cancelable. Recover
        // the existing dirty editor instead of unmounting its unsaved draft.
        // Ignore a queued close from an earlier cleanup/reopening.
        if (e.target === e.currentTarget && !e.currentTarget.open) {
          if ((dirty || busy) && e.currentTarget.isConnected) {
            e.currentTarget.showModal();
            requestClose();
          } else onClose();
        }
      }}
      onClick={(e) => {
        // A resize or text-selection drag can finish outside and produce a
        // DIALOG click. Only a gesture that also started on the backdrop closes.
        const startedOnBackdrop = backdropPress.current;
        backdropPress.current = false;
        if (startedOnBackdrop && e.target === ref.current) {
          const r = ref.current.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            requestClose();
        }
      }}
      aria-labelledby="modal-title"
    >
      <LiveMessage event={announcement} paused={discard} />
      <div className="modal-heading">
        <h2 id="modal-title">{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close dialog"
          aria-disabled={busy}
          onClick={requestClose}
        >
          <X aria-hidden="true" size={20} />
        </button>
      </div>
      {feedback?.error && (
        <div
          ref={feedbackRef}
          className="alert error modal-feedback"
          role="alert"
          tabIndex={-1}
        >
          {feedback.text}
        </div>
      )}
      {discard ? (
        <div className="discard-prompt" role="alert">
          <h3>Discard changes?</h3>
          <p>Your unsaved changes will be lost.</p>
          <div className="modal-actions">
            <button
              className="secondary"
              autoFocus
              onClick={() => setDiscard(false)}
            >
              Keep editing
            </button>
            <button className="danger-button filled" onClick={onClose}>
              Discard changes
            </button>
          </div>
        </div>
      ) : (
        children
      )}
    </dialog>
  );
}
function TransactionModal({
  transaction,
  selectedMonth = monthKey(),
  currency,
  epoch,
  categoryNames = categories,
  categoryOptions = {
    income: categories.filter((c) =>
      ["Salary", "Freelance", "Gifts", "Other"].includes(c),
    ),
    expense: expenseCategories,
  },
  onClose,
  onSave,
  onDelete,
}) {
  const [form, setForm] = useState(
      (transaction && {
        ...transaction,
        amount: formatAmountInput("", String(transaction.amount), 0, currency).text,
      }) || {
        id: crypto.randomUUID(),
        type: "expense",
        amount: "",
        description: "",
        category: categoryOptions.expense[0] || "Other",
        date: selectedMonth === monthKey() ? today() : selectedMonth + "-01",
        note: "",
      },
    ),
    [amountCurrency, setAmountCurrency] = useState(currency),
    [reviewedEpoch, setReviewedEpoch] = useState(epoch),
    [error, setError] = useState({}),
    [saving, setSaving] = useState(false),
    [saveNotice, setSaveNotice] = useState(null),
    [repeat, setRepeat] = useState("");
  const original = useRef(transaction),
    initial = useRef(form),
    submission = useRef({ pending: false, completed: null }),
    amountInput = useRef(null),
    draftEpoch = useRef(epoch),
    remembered = useRef({ [form.type]: form.category });
  const dirty = JSON.stringify(form) !== JSON.stringify(initial.current) || repeat !== "";
  // A currency notification must not relabel/reinterpret a populated draft.
  // Clearing the amount starts a new entry; otherwise confirmation is explicit.
  useLayoutEffect(() => {
    if (form.amount === "") setAmountCurrency(currency);
  }, [currency, form.amount]);
  const currencyChanged = amountCurrency !== currency;
  const ledgerChanged = !transaction && reviewedEpoch !== epoch;
  const categoryAvailable = categoryOptions[form.type].includes(form.category);
  const defaultForType = (type) =>
    categoryOptions[type].includes(remembered.current[type])
      ? remembered.current[type]
      : type === "income" && categoryOptions.income.includes("Salary")
        ? "Salary"
        : categoryOptions[type][0] || "Other";
  const change = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (key === "amount")
      setError((current) => ({ ...current, amount: undefined }));
  };
  const signedAmount = parseEntryAmount(form.amount, amountCurrency);
  const amount =
    form.type === "expense" && signedAmount !== null
      ? Math.abs(signedAmount)
      : signedAmount;
  async function submit(e) {
    e.preventDefault();
    // Claim synchronously; two activations can arrive before React renders
    // disabled controls. A committed draft also stays consumed after await.
    // After repeat-add focuses Amount, repeats must not validate the
    // untouched blank draft or erase the success. Input starts the next draft.
    if (submission.current.pending || submission.current.completed === form.id ||
        (submission.current.completed && !dirty)) return;
    setSaveNotice(null);
    const errors = {};
    if (ledgerChanged)
      errors.ledger = "The ledger was restored or reset. Review and confirm your draft below before saving.";
    if (currencyChanged)
      errors.amount = `The ledger currency changed to ${currency}. Review and confirm the amount below; your draft is kept.`;
    else if (
      form.type === "expense" &&
      hasLeadingPlus(form.amount) &&
      signedAmount > 0 &&
      (amountCurrency !== "VND" || Number.isInteger(signedAmount))
    )
      errors.amount =
        "A plus sign means income. Switch to Income, or remove the plus sign for an expense.";
    else if (form.type === "income" && signedAmount < 0)
      errors.amount =
        "Negative amounts are expenses. Switch to Expense, or enter a positive income amount.";
    else if (signedAmount === null && String(form.amount).trim())
      errors.amount = entryAmountError(form.amount, amountCurrency);
    else if (!Number.isFinite(amount) || amount <= 0 || amount > 1e15)
      errors.amount =
        "Enter an amount greater than zero, up to 1,000,000,000,000,000.";
    else if (amountCurrency === "VND" && !Number.isInteger(amount))
      errors.amount = "Use whole đồng amounts (no decimals).";
    else if (
      amountCurrency !== "VND" &&
      Math.abs(amount * 100 - Math.round(amount * 100)) > 0.00001
    )
      errors.amount = "Use no more than two decimal places.";
    if (!form.description.trim()) errors.description = "Enter a description.";
    if (!categoryAvailable)
      errors.category =
        "This category is no longer available. Choose another category; your draft is kept.";
    if (validDate(form.date) !== form.date)
      errors.date = "Enter a valid date from 1900 through 2200.";
    setError(errors);
    if (Object.keys(errors).length) {
      setTimeout(
        () => document.querySelector('dialog [aria-invalid="true"]')?.focus(),
        0,
      );
      return;
    }
    const another = e.nativeEvent.submitter?.value === "another";
    submission.current.pending = true;
    setSaving(true);
    try {
      const saved = await onSave(
        {
          ...form,
          amount,
          description: form.description.trim(),
          note: form.note.trim(),
        },
        original.current,
        { another, openedEpoch: draftEpoch.current, enteredCurrency: amountCurrency, repeat: transaction ? undefined : repeat || undefined },
      );
      if (saved) submission.current.completed = form.id;
      if (saved && another) {
        // Save-and-add-another begins a fresh draft in the committed ledger,
        // not the ledger in which the previous draft was originally opened.
        draftEpoch.current = saved.epoch;
        setReviewedEpoch(saved.epoch);
        const next = {
          ...form,
          id: crypto.randomUUID(),
          amount: "",
          description: "",
          note: "",
        };
        initial.current = next;
        setForm(next);
        setRepeat("");
        setSaveNotice({ id: crypto.randomUUID(), text: saved.message, polite: true });
      }
    } finally {
      submission.current.pending = false;
      setSaving(false);
    }
  }
  return (
    <Modal
      // A new draft needs a fresh native scroll viewport; pending scrolling
      // from the consumed form must not move its newly focused Amount.
      key={form.id}
      className="transaction-modal"
      initialFocus={amountInput}
      title={transaction ? "Transaction details" : "A new little detail"}
      onClose={onClose}
      dirty={dirty}
      busy={saving}
      announcement={saveNotice}
    >
      <p className="modal-description">
        {transaction
          ? "Keep your ledger up to date."
          : "Big or small, it all adds up."}
      </p>
      <form
        onSubmit={submit}
        aria-busy={saving}
        noValidate
      >
        <fieldset className="transaction-fields" disabled={saving}>
          <div className="transaction-editor-body">
            <div className="type-toggle">
              {["expense", "income"].map((type) => (
                <button
                  key={type}
                  type="button"
                  className={form.type === type ? "selected" : ""}
                  aria-pressed={form.type === type}
                  onClick={() => {
                    setForm({
                      ...form,
                      type,
                      category:
                        ((remembered.current[form.type] = form.category),
                        defaultForType(type)),
                    });
                    setError((current) => ({ ...current, amount: undefined }));
                  }}
                >
                  {type === "income" ? (
                    <ArrowDownLeft aria-hidden="true" size={17} />
                  ) : (
                    <ArrowUpRight aria-hidden="true" size={17} />
                  )}{" "}
                  {type === "income" ? "Income" : "Expense"}
                </button>
              ))}
            </div>
            <label className="field">
              Amount ({amountCurrency})
              <input
                ref={amountInput}
                type="text"
                inputMode={amountCurrency === "VND" ? "numeric" : "decimal"}
                min={amountCurrency === "VND" ? "1" : "0.01"}
                max="1000000000000000"
                step={amountCurrency === "VND" ? "1" : "0.01"}
                placeholder="0"
                required
                value={form.amount}
                aria-invalid={!!error.amount}
                aria-describedby={error.amount ? "amount-error" : undefined}
                onChange={(e) =>
                  change("amount", groupAmountField(e, form.amount, amountCurrency))
                }
              />
              {error.amount && (
                <span id="amount-error" className="error-text">
                  {error.amount}
                </span>
              )}
              <span className="helper">
                {amountCurrency === "VND"
                  ? "Whole đồng; commas are added as you type."
                  : "Commas are added as you type; use a dot for decimals, e.g. 1,234.56."}
                {form.type === "expense"
                  ? " Enter the amount with or without a minus sign."
                  : " Enter a positive income amount; a leading + is optional."}
                {!(form.type === "expense" && hasLeadingPlus(form.amount)) &&
                amount > 0 &&
                (amountCurrency !== "VND" || Number.isInteger(amount))
                  ? ` ${money(amount, amountCurrency)}`
                  : ""}
              </span>
            </label>
            {currencyChanged && (
              <div className="alert error">
                <p id="draft-currency-warning" role="alert">
                  Your draft amount is in {amountCurrency}. The ledger now uses {currency}.
                  Review the amount before confirming; it will not be converted.
                </p>
                <button
                  type="button"
                  className="secondary"
                  aria-describedby="draft-currency-warning"
                  onClick={() => {
                    // Move focus before removing the confirmation control.
                    amountInput.current?.focus();
                    setAmountCurrency(currency);
                    draftEpoch.current = epoch;
                    setReviewedEpoch(epoch);
                    setError((current) => ({ ...current, amount: undefined }));
                  }}
                >
                  Confirm amount in {currency}
                </button>
              </div>
            )}
            {ledgerChanged && !currencyChanged && (
              <div className="alert" id="draft-ledger-warning">
                <p>{error.ledger || "The ledger was restored or reset in another tab. Your draft is kept. Review its date, amount and category before adding it to the current ledger."}</p>
                <button type="button" className="secondary" aria-describedby="draft-ledger-warning" onClick={() => {
                  amountInput.current?.focus();
                  draftEpoch.current = epoch;
                  setReviewedEpoch(epoch);
                  setError((current) => ({ ...current, ledger: undefined }));
                }}>Confirm draft in restored ledger</button>
              </div>
            )}
            {saveNotice && (
              <p className="alert transaction-save-feedback">{saveNotice.text}</p>
            )}
            <label className="field">
              Description
              <input
                placeholder={
                  form.type === "income"
                    ? "e.g. Monthly salary"
                    : "e.g. Coffee with a friend"
                }
                required
                maxLength="120"
                value={form.description}
                aria-invalid={!!error.description}
                aria-describedby={
                  error.description ? "description-error" : undefined
                }
                onChange={(e) => change("description", e.target.value)}
              />
              {error.description && (
                <span id="description-error" className="error-text">
                  {error.description}
                </span>
              )}
            </label>
            <div className="form-grid">
              <label className="field">
                Category
                <select
                  value={categoryAvailable ? form.category : ""}
                  aria-invalid={!categoryAvailable || !!error.category}
                  aria-describedby={
                    !categoryAvailable || error.category
                      ? "category-error"
                      : undefined
                  }
                  onChange={(e) => {
                    change("category", e.target.value);
                    setError((current) => ({ ...current, category: undefined }));
                  }}
                >
                  {!categoryAvailable && (
                    <option value="" disabled>
                      Choose a current category
                    </option>
                  )}
                  {categoryOptions[form.type].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                {(!categoryAvailable || error.category) && (
                  <span id="category-error" className="error-text" role="alert">
                    {error.category ||
                      `“${form.category}” was removed or changed in another tab. Choose a current category; your draft is kept.`}
                  </span>
                )}
              </label>
              <label className="field">
                Date
                <input
                  type="date"
                  required
                  min="1900-01-01"
                  max="2200-12-31"
                  value={form.date}
                  aria-invalid={!!error.date}
                  aria-describedby={error.date ? "date-error" : undefined}
                  onChange={(e) => change("date", e.target.value)}
                />
                {error.date && (
                  <span id="date-error" className="error-text">
                    {error.date}
                  </span>
                )}
              </label>
            </div>
            {!transaction && (
              <label className="field">
                Repeats
                <select value={repeat} onChange={(e) => setRepeat(e.target.value)} aria-describedby={repeat ? "repeat-help" : undefined}>
                  <option value="">Does not repeat</option>
                  <option value="weekly">Every week</option>
                  <option value="monthly">Every month</option>
                  <option value="yearly">Every year</option>
                </select>
                {repeat && (
                  <span id="repeat-help" className="helper">
                    Next dates appear on Overview to add or skip. Nothing is added automatically.
                  </span>
                )}
              </label>
            )}
            <label className="field">
              Note <span className="optional">optional</span>
              <textarea
                maxLength="500"
                rows="2"
                placeholder="Anything you’d like to remember?"
                value={form.note}
                onChange={(e) => change("note", e.target.value)}
              />
            </label>
          </div>
          <div className="modal-actions transaction-actions">
            {transaction ? (
              <button
                type="button"
                className="danger-button"
                onClick={() => onDelete(transaction.id, original.current)}
              >
                <Trash2 aria-hidden="true" size={16} />
                Delete
              </button>
            ) : null}
            <button className="primary" type="submit" aria-label={transaction ? "Save changes" : "Add transaction"}>
              <Check aria-hidden="true" size={16} />
              {saving ? "Saving…" : transaction ? "Save changes" : "Add"}
            </button>
            {!transaction && (
              <button className="secondary" type="submit" value="another"
                onMouseDown={(event) => event.preventDefault()}>
                Save and add another
              </button>
            )}
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
function BudgetModal({
  budget,
  currency,
  category,
  monthName,
  onSave,
  onClose,
  categoryNames = expenseCategories,
  previousBudget = {},
}) {
  const [values, setValues] = useState(budget);
  const initial = useRef(budget),
    saveError = useRef(null),
    [errors, setErrors] = useState({}),
    [saveFailed, setSaveFailed] = useState(false);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial.current);
  const requestClose = () =>
    dirty
      ? document.querySelector("dialog .modal-heading .icon-button")?.click()
      : onClose();
  return (
    <Modal title={`Plan for ${monthName}`} onClose={onClose} dirty={dirty}>
      <p className="modal-description">
        Set a monthly limit per category in {currency}. Leave blank to remove a
        limit.
      </p>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const invalid = {};
          for (const [key, value] of Object.entries(values)) {
            const error = budgetLimitError(value, currency);
            if (error) invalid[key] = error;
          }
          const form = e.currentTarget;
          if (Object.keys(invalid).length) {
            // Leave the field before attaching its error description, so a
            // reader does not announce it there and again at the summary.
            form.querySelector('button[type="submit"]')?.focus({ preventScroll: true });
          }
          setErrors(invalid);
          setSaveFailed(Object.keys(invalid).length > 0);
          if (Object.keys(invalid).length) {
            requestAnimationFrame(() => {
              // Explain the failed save before asking a reader to narrate a
              // potentially very long, invalid raw number. Field links below
              // let the user choose when to return to that unchanged input.
              if (form.isConnected) saveError.current?.focus();
            });
            return;
          }
          onSave(
            Object.fromEntries(
              Object.entries(values)
                .filter(([, v]) => parseEntryAmount(v, currency) > 0)
                .map(([k, v]) => [k, parseEntryAmount(v, currency)]),
            ),
            initial.current,
          );
        }}
      >
        {saveFailed && Object.values(errors).some(Boolean) && (
          <div className="alert error">
            <h3
              id="budget-save-error"
              ref={saveError}
              tabIndex={-1}
              aria-describedby={`budget-error-${categoryNames.indexOf(Object.keys(errors).find((c) => errors[c]))}`}
            >
              Budget not saved. Fix the highlighted limits.
            </h3>
            <ul>
              {Object.keys(errors).filter((c) => errors[c]).map((c) => (
                <li key={c}>
                  <button
                    type="button"
                    className="text-button"
                    onClick={(e) => e.currentTarget.form.elements.namedItem(c)?.focus()}
                  >
                    {c} monthly limit
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="budget-form">
          {!category && (
            <div className="copy-budget">
              <button
                type="button"
                className="secondary"
                disabled={!Object.keys(previousBudget).length}
                onClick={() => setValues({ ...previousBudget, ...values })}
              >
                Copy last month
              </button>
              <span className="helper">
                {Object.keys(previousBudget).length
                  ? "Fills missing categories; existing limits stay unchanged."
                  : "No budget was set last month."}
              </span>
            </div>
          )}
          {(category ? [category] : categoryNames).map((c) => (
            <label className="budget-field" key={c}>
              <span>
                <CategoryIcon category={c} />
                {c}
              </span>
              <input
                aria-label={`${c} monthly limit`}
                name={c}
                autoFocus={c === category}
                type="text"
                inputMode={currency === "VND" ? "numeric" : "decimal"}
                min="0"
                max={budgetLimitMax(currency)}
                step={currency === "VND" ? "1" : "0.01"}
                placeholder="No limit"
                value={budgetDisplay(values[c], currency)}
                aria-invalid={!!errors[c]}
                aria-describedby={errors[c] ? `budget-error-${categoryNames.indexOf(c)}` : undefined}
                onChange={(e) =>
                  setValues({
                    ...values,
                    [c]: groupAmountField(e, budgetDisplay(values[c], currency), currency),
                  })
                }
                onBlur={(e) => {
                  const n = parseEntryAmount(values[c], currency);
                  const error = budgetLimitError(values[c], currency);
                  const toSubmit = e.relatedTarget?.type === "submit" &&
                    e.relatedTarget.form === e.currentTarget.form;
                  // Submit owns invalid-field feedback. Normal blur still
                  // validates, and safe amounts always retain normalization.
                  if (!error || !toSubmit)
                    setErrors((current) => ({ ...current, [c]: error }));
                  if (
                    n !== null &&
                    !error
                  )
                    setValues((current) => ({ ...current, [c]: n }));
                }}
              />
              {String(values[c] ?? "").trim() &&
                !budgetLimitError(values[c], currency) && (
                  <span className="budget-amount-preview helper">
                    {money(parseEntryAmount(values[c], currency), currency)}
                  </span>
                )}
              {errors[c] && <span id={`budget-error-${categoryNames.indexOf(c)}`} className="error-text">{errors[c]}</span>}
            </label>
          ))}
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={requestClose}>
            Cancel
          </button>
          <button type="submit" className="primary">Save budgets</button>
        </div>
      </form>
    </Modal>
  );
}
function Savings({ transactions, month, monthName, plan, currency, fmt, onEdit }) {
  const s = savingsSummary(transactions, month, plan, currency);
  const emergency = s.funds.find((f) => f.target !== undefined);
  return (
    <>
      <section className="stats-grid savings-stats" aria-label="Savings summary">
        <div className="stat-card balance-card">
          <div className="stat-top">
            <span>{s.thisMonth < 0 ? `Overspent in ${monthName}` : `Saved in ${monthName}`}</span>
            <PiggyBank aria-hidden="true" size={19} />
          </div>
          <div className="stat-value">{fmt(Math.abs(s.thisMonth))}</div>
          <div className="stat-foot">Money in minus money out</div>
        </div>
        <Stat
          label="Saved so far"
          value={s.soFar < 0 ? `−${fmt(-s.soFar)}` : fmt(s.soFar)}
          icon={Wallet}
          tone="green"
          foot={`All months through ${monthName}`}
        />
        <Stat
          label="Emergency target"
          value={emergency ? fmt(emergency.target) : "—"}
          icon={ShieldCheck}
          tone="blue"
          foot={
            emergency
              ? `${plan.emergencyMonths} months of average spending`
              : "No emergency fund chosen"
          }
        />
        <div className="stat-card savings-edit-card">
          <div className="stat-top">
            <span>Your split</span>
          </div>
          <p className="savings-split-text">
            {plan.funds.map((f) => `${f.name} ${f.percent}%`).join(" · ")}
          </p>
          <button className="secondary" onClick={onEdit}>
            <Pencil aria-hidden="true" size={15} /> Edit plan
          </button>
        </div>
      </section>
      {s.thisMonth <= 0 && (
        <p className="alert savings-note">
          {s.thisMonth < 0
            ? `You spent more than you earned in ${monthName}, so there is nothing to split this month.`
            : `No savings recorded for ${monthName} yet. Add income and expenses to see your split.`}
        </p>
      )}
      <div className="budget-cards savings-cards">
        {s.funds.map((f) => {
          const progress = f.target ? Math.min((f.soFar / f.target) * 100, 100) : 0;
          return (
            <section className="panel budget-category savings-fund" key={f.id}>
              <div className="budget-label">
                <h2>{f.name}</h2>
                <span className="money-amount">{f.percent}%</span>
              </div>
              <dl className="savings-values">
                <div>
                  <dt>This month</dt>
                  <dd className="money-amount">{fmt(f.thisMonth)}</dd>
                </div>
                <div>
                  <dt>So far</dt>
                  <dd className="money-amount">{fmt(f.soFar)}</dd>
                </div>
              </dl>
              {f.target !== undefined &&
                (f.target > 0 ? (
                  <div className="savings-target">
                    <div
                      className="progress-track"
                      role="progressbar"
                      aria-label={`${f.name} progress toward target`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(progress)}
                    >
                      <span style={{ width: `${progress}%` }} />
                    </div>
                    <p className="helper">
                      {progress >= 100
                        ? "Target reached. You could move this share to your other funds."
                        : `${Math.round(progress)}% of ${fmt(f.target)} target`}
                    </p>
                  </div>
                ) : (
                  <p className="helper">Record some expenses to set a target.</p>
                ))}
            </section>
          );
        })}
      </div>
      <p className="helper">
        Amounts follow your current split; changing it recalculates every month.
        This is a plan only: no money is moved between accounts. The suggested
        split is a starting point, not financial advice.
      </p>
    </>
  );
}
function SavingsPlanModal({ plan, onSave, onClose }) {
  const toDraft = (p) => ({
    ...p,
    funds: p.funds.map((f) => ({ ...f, percent: String(f.percent) })),
  });
  const initial = useRef(plan),
    [draft, setDraft] = useState(() => toDraft(plan)),
    [showErrors, setShowErrors] = useState(false),
    formRef = useRef(null);
  const errors = savingsPlanErrors(draft),
    visible = showErrors ? errors : {};
  const total = draft.funds.reduce((sum, f) => sum + (Number(f.percent) || 0), 0);
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(initial.current));
  const setFund = (i, change) =>
    setDraft({ ...draft, funds: draft.funds.map((f, j) => (j === i ? { ...f, ...change } : f)) });
  return (
    <Modal title="Savings plan" onClose={onClose} dirty={dirty}>
      <p className="modal-description">
        Choose how to divide each month’s savings. Shares must add up to 100%.
      </p>
      <form
        ref={formRef}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (Object.keys(errors).length) {
            setShowErrors(true);
            const first = Object.keys(errors)[0];
            requestAnimationFrame(() =>
              formRef.current
                ?.querySelector(first === "total" ? "#savings-total" : `[data-field="${first}"]`)
                ?.focus(),
            );
            return;
          }
          onSave(
            {
              funds: draft.funds.map((f) => ({ id: f.id, name: f.name.trim(), percent: Number(f.percent) })),
              emergencyFund: draft.emergencyFund,
              emergencyMonths: draft.emergencyMonths,
            },
            initial.current,
          );
        }}
      >
        <div className="savings-plan-rows">
          {draft.funds.map((f, i) => (
            <fieldset className="savings-plan-row" key={f.id}>
              <legend className="sr-only">Fund {i + 1}</legend>
              <label className="field">
                Fund name
                <input
                  data-field={`name-${i}`}
                  maxLength="40"
                  value={f.name}
                  aria-invalid={!!visible[`name-${i}`]}
                  aria-describedby={visible[`name-${i}`] ? `savings-name-error-${i}` : undefined}
                  onChange={(e) => setFund(i, { name: e.target.value })}
                />
                {visible[`name-${i}`] && (
                  <span id={`savings-name-error-${i}`} className="error-text">{visible[`name-${i}`]}</span>
                )}
              </label>
              <label className="field savings-percent">
                Share (%)
                <input
                  data-field={`percent-${i}`}
                  inputMode="numeric"
                  maxLength="3"
                  value={f.percent}
                  aria-invalid={!!visible[`percent-${i}`]}
                  aria-describedby={visible[`percent-${i}`] ? `savings-percent-error-${i}` : undefined}
                  onChange={(e) => setFund(i, { percent: e.target.value.replace(/\D/g, "") })}
                />
                {visible[`percent-${i}`] && (
                  <span id={`savings-percent-error-${i}`} className="error-text">{visible[`percent-${i}`]}</span>
                )}
              </label>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove ${f.name.trim() || `fund ${i + 1}`}`}
                disabled={draft.funds.length === 1}
                onClick={() =>
                  setDraft({
                    ...draft,
                    funds: draft.funds.filter((_, j) => j !== i),
                    emergencyFund: draft.emergencyFund === f.id ? null : draft.emergencyFund,
                  })
                }
              >
                <Trash2 aria-hidden="true" size={16} />
              </button>
            </fieldset>
          ))}
        </div>
        <div className="savings-plan-actions">
          <button
            type="button"
            className="secondary"
            disabled={draft.funds.length >= MAX_FUNDS}
            onClick={() =>
              setDraft({
                ...draft,
                funds: [...draft.funds, { id: `fund-${crypto.randomUUID()}`, name: "", percent: "0" }],
              })
            }
          >
            <Plus aria-hidden="true" size={15} /> Add fund
          </button>
          <button type="button" className="text-button" onClick={() => setDraft(toDraft(defaultSavingsPlan()))}>
            Use suggested split
          </button>
        </div>
        <p
          id="savings-total"
          tabIndex={-1}
          className={visible.total ? "error-text" : "helper"}
          aria-live="polite"
        >
          {visible.total || `Total: ${total}%`}
        </p>
        <div className="savings-emergency">
          <label className="field">
            Emergency fund
            <select
              value={draft.emergencyFund ?? ""}
              onChange={(e) => setDraft({ ...draft, emergencyFund: e.target.value || null })}
            >
              <option value="">None</option>
              {draft.funds.map((f, i) => (
                <option key={f.id} value={f.id}>{f.name.trim() || `Fund ${i + 1}`}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Target
            <select
              value={draft.emergencyMonths}
              disabled={!draft.emergencyFund}
              onChange={(e) => setDraft({ ...draft, emergencyMonths: Number(e.target.value) })}
            >
              {[...new Set([3, 6, 9, 12, draft.emergencyMonths])].sort((a, b) => a - b).map((n) => (
                <option key={n} value={n}>{n} months of spending</option>
              ))}
            </select>
          </label>
        </div>
        <div className="modal-actions">
          <button
            type="button"
            className="secondary"
            onClick={() =>
              dirty
                ? document.querySelector("dialog .modal-heading .icon-button")?.click()
                : onClose()
            }
          >
            Cancel
          </button>
          <button type="submit" className="primary">Save plan</button>
        </div>
      </form>
    </Modal>
  );
}
function ImportModal(props) {
  return <CSVImportModal {...props} Modal={Modal} />;
}
const root = createRoot(document.getElementById("root"));
ledgerStorage.initialize().then(
  (snapshot) => root.render(<App initialSnapshot={snapshot} />),
  (error) => root.render(<App initialSnapshot={ledgerStorage.unavailableSnapshot(error)} />),
);
