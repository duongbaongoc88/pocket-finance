import React, { useState, useRef, useLayoutEffect } from "react";
import { Upload, FileSpreadsheet, Check } from "lucide-react";
import {
  decodeCSV,
  readCSV,
  guessMapping,
  mapRows,
  deduplicate,
  money,
} from "./finance.mjs";
import { importCurrencies, dateWarnings, dateOrderError } from "./csv.mjs";

export default function CSVImportModal({
  currency,
  reviewVersion = 0,
  existing,
  onImport,
  onClose,
  categoryNames,
  Modal,
}) {
  const [source, setSource] = useState(null),
    [mapping, setMapping] = useState({}),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [encoding, setEncoding] = useState("auto"),
    [headerRow, setHeaderRow] = useState(""),
    [dateOrder, setDateOrder] = useState(""),
    [numberFormat, setNumberFormat] = useState("dot"),
    [positiveExpenses, setPositiveExpenses] = useState(false),
    [skipDuplicates, setSkipDuplicates] = useState(true),
    [included, setIncluded] = useState([]),
    [categoryMapping, setCategoryMapping] = useState({}),
    [confirmation, setConfirmation] = useState(null),
    [skipInvalid, setSkipInvalid] = useState(false),
    [previewPage, setPreviewPage] = useState(0),
    [reconfirmation, setReconfirmation] = useState(null),
    [announcement, setAnnouncement] = useState(null);
  const file = useRef(null),
    loadVersion = useRef(0),
    loadSettings = useRef(null),
    headerInput = useRef(null),
    changeButton = useRef(null),
    reviewHeading = useRef(null),
    fileInput = useRef(null),
    confirmationInput = useRef(null),
    importButton = useRef(null),
    lastFocusedControl = useRef(null),
    fileFocus = useRef(null),
    reconfirmationId = useRef(0),
    feedback = useRef({ currency, reviewVersion, reset: null, summary: null, id: 0 });
  // Consent applies to the currency actually reviewed, not a changing label.
  // Derive this before effects so a cross-tab change cannot render enabled.
  const confirmed = confirmation?.currency === currency && confirmation?.version === reviewVersion;
  const currencyHint = "Confirm the statement currency to continue.";
  function resetConfirmation(announce = true) {
    setConfirmation(null);
    setReconfirmation(announce ? {
      id: ++reconfirmationId.current,
      text: currencyHint,
    } : null);
  }
  useLayoutEffect(() => {
    // Loading hides the file input. Keep focus inside the review unless the
    // user already moved to another control during an async read.
    // A successful choice starts the new review at its heading, rather than
    // returning to the same Change control that launched the native picker.
    const request = fileFocus.current;
    if (request?.target === (source ? "review" : "picker")) {
      if (
        document.activeElement === document.body ||
        document.activeElement === request.origin
      )
        (source ? reviewHeading : fileInput).current?.focus();
      fileFocus.current = null;
    }
    // A failed reparse can remove the next control after Header row.
    if (error) {
      fileFocus.current = null;
      if (document.activeElement === document.body)
        headerInput.current?.focus();
    }
  }, [source, error]);
  function keepFocusedControlVisible() {
    const dialog = headerInput.current?.closest("dialog"),
      footer = dialog?.querySelector(".import-actions"),
      focused = document.activeElement;
    if (
      !dialog ||
      !footer ||
      !focused?.matches("input,select,textarea,button,.import-review-heading") ||
      !dialog.contains(focused) ||
      footer.contains(focused)
    )
      return;
    // Validation can add content above a focused mapping without moving focus.
    // Scroll only this dialog, accounting for its overlaid action area.
    const bounds = dialog.getBoundingClientRect(),
      rect = focused.getBoundingClientRect(),
      top = bounds.top + dialog.clientTop + 12,
      bottom = Math.min(bounds.bottom - dialog.clientTop, footer.getBoundingClientRect().top) - 12;
    if (rect.bottom > bottom) dialog.scrollTop += rect.bottom - bottom;
    else if (rect.top < top) dialog.scrollTop += rect.top - top;
  }
  useLayoutEffect(keepFocusedControlVisible);
  const fieldsReady =
    mapping.date &&
    mapping.description &&
    (mapping.amount || mapping.debit || mapping.credit);
  const dates = dateWarnings(source, mapping),
    dateConflict = dateOrderError(dates, dateOrder),
    ready = fieldsReady && !dateConflict && (!dates.needsOrder || dateOrder);
  const detected = importCurrencies(source, mapping),
    mismatched = detected.filter((c) => c !== currency);
  const result =
    source && ready
      ? mapRows(source.rows, mapping, {
          dayFirst: dateOrder !== "month",
          positiveExpenses,
          categoryNames,
          categoryMapping,
          currency,
          numberFormat,
          headerRow: source.headerRow,
        })
      : { valid: [], invalid: [] };
  const dedup = deduplicate(result.valid, existing),
    duplicateRows = new Set(dedup.duplicates.map((t) => t.importRow));
  const incoming = result.valid.filter(
    (t) =>
      !skipDuplicates ||
      !duplicateRows.has(t.importRow) ||
      included.includes(t.importRow),
  );
  const unknown =
    source && mapping.category
      ? [
          ...new Set(
            source.rows
              .map((row) => String(row[mapping.category] || "").trim())
              .filter(
                (name) =>
                  name &&
                  !categoryNames.some(
                    (c) => c.toLowerCase() === name.toLowerCase(),
                  ),
              ),
          ),
        ]
      : [];
  const unmapped = unknown.filter(
    (name) =>
      !Object.hasOwn(categoryMapping, name) ||
      !categoryNames.includes(categoryMapping[name]),
  );
  const canImport =
    !loading &&
    incoming.length &&
    confirmed &&
    !mismatched.length &&
    !dateConflict &&
    !unmapped.length &&
    (!result.invalid.length || skipInvalid);
  useLayoutEffect(() => {
    const button = importButton.current, active = document.activeElement;
    // Disabling the focused native button can blur it to BODY before effects.
    // Restore only that lost focus, never a different control the user chose.
    if (!canImport && lastFocusedControl.current === button &&
        (active === button || active === document.body))
      confirmationInput.current?.focus({ preventScroll: true });
  }, [canImport]);
  const income = incoming
      .filter((t) => t.type === "income")
      .reduce((a, t) => a + t.amount, 0),
    expenses = incoming
      .filter((t) => t.type === "expense")
      .reduce((a, t) => a + t.amount, 0);
  const summary = [
    !fieldsReady && "Missing required columns: map date, description, and amount or debit and credit.",
    dateConflict && "Date order conflicts with this file; change it before importing.",
    mismatched.length > 0 && `Import blocked: ${mismatched.join(", ")} does not match this ${currency} ledger. No conversion is performed.`,
    `${incoming.length} ready. ${skipDuplicates ? result.valid.length - incoming.length : 0} skipped.`,
    `Money in ${money(income, currency)}. Money out ${money(expenses, currency)}.`,
  ].filter(Boolean).join(" ");
  useLayoutEffect(() => {
    const previous = feedback.current,
      currencyChanged = previous.currency !== currency || previous.reviewVersion !== reviewVersion;
    previous.currency = currency;
    previous.reviewVersion = reviewVersion;
    // Clear the old consent even if the currency later changes back. The same
    // feedback event below owns the reminder, rather than competing totals.
    if (currencyChanged) setConfirmation(null);
    if (!source || loading) {
      setAnnouncement(null);
      return;
    }
    let reset = reconfirmation;
    if (currencyChanged) {
      reset = { id: ++reconfirmationId.current, text: currencyHint };
      setReconfirmation(reset);
    }
    const reminder = currencyChanged || (!!reset && previous.reset !== reset.id),
      changed = previous.summary !== summary;
    previous.reset = reset?.id;
    previous.summary = summary;
    // One live event owns review feedback. Separate error alerts and financial
    // live regions would speak ahead of (and sometimes duplicate) the reminder.
    if (reminder || changed)
      setAnnouncement({
        id: ++previous.id,
        // A reset needs one short instruction, not another narration of every
        // preview total. The complete review stays visible and navigable.
        text: reminder ? currencyHint : summary,
        polite: !reminder,
      });
    else if (!reset) setAnnouncement(null);
  }, [source, loading, reconfirmation, summary, currency, reviewVersion]);
  async function load(
    selected = file.current,
    newEncoding = encoding,
    newHeader = headerRow,
  ) {
    if (!selected) return;
    const nextHeader = newHeader ? Number(newHeader) : undefined;
    const previous = loadSettings.current;
    // Automatic and explicit selection of the same effective row share the
    // same parsed statement. Neither should discard review choices or focus.
    if (
      previous?.file === selected &&
      previous.encoding === newEncoding &&
      (previous.headerRow === nextHeader ||
        (previous.parsed &&
          (nextHeader ?? previous.parsed.detectedHeaderRow) ===
            previous.parsed.headerRow))
    ) {
      previous.headerRow = nextHeader;
      return;
    }
    const settings = {
      file: selected,
      encoding: newEncoding,
      headerRow: nextHeader,
    };
    loadSettings.current = settings;
    file.current = selected;
    const version = ++loadVersion.current;
    setError("");
    // Keep Change and the preview mounted as keyboard focus moves on blur.
    // Import is blocked until the replacement statement has finished reading.
    setLoading(true);
    resetConfirmation(false);
    try {
      if (selected.size > 5 * 1024 * 1024)
        throw Error("Choose a CSV smaller than 5 MB.");
      const decoded = decodeCSV(await selected.arrayBuffer(), newEncoding),
        parsed = readCSV(
          decoded.text,
          nextHeader === undefined ? {} : { headerRow: nextHeader },
        );
      if (version !== loadVersion.current) return;
      settings.parsed = parsed;
      setSource({ ...parsed, name: selected.name, encoding: decoded.encoding });
      setMapping(guessMapping(parsed.headers));
      resetConfirmation();
      setSkipInvalid(false);
      setIncluded([]);
      setCategoryMapping({});
      setPreviewPage(0);
    } catch (e) {
      if (version === loadVersion.current) {
        setSource(null);
        setError(e.message);
      }
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }
  function preset(value) {
    const next = value === "vn" ? "day" : value === "us" ? "month" : "";
    if (next !== dateOrder) {
      setDateOrder(next);
      resetConfirmation();
    }
  }
  return (
    <Modal
      title="Bring your transactions along"
      onClose={onClose}
      wide
      dirty={!!source || loading}
      onFocus={(event) => {
        lastFocusedControl.current = event.target;
        keepFocusedControlVisible();
      }}
      announcement={source && !loading ? announcement : null}
    >
      <p className="modal-description">
        Import into your {currency} ledger. No currency conversion is performed.
        Your file stays in this browser.
      </p>
      {/* A short state cue travels with native focus; the full instruction is
          still announced once by the live region, without changing Tab order. */}
      <span id="import-confirmation-state" hidden>
        Statement currency unconfirmed.
      </span>
      <div className="form-grid import-file-options">
        <label className="field">
          File encoding
          <select
            aria-describedby={confirmed ? undefined : "import-confirmation-state"}
            value={encoding}
            onChange={(e) => {
              setEncoding(e.target.value);
              load(file.current, e.target.value);
            }}
          >
            <option value="auto">Auto: UTF-8 or Unicode BOM</option>
            <option value="utf-8">UTF-8</option>
            <option value="utf-16le">UTF-16 LE</option>
            <option value="utf-16be">UTF-16 BE</option>
            <option value="windows-1258">Vietnamese Windows-1258</option>
            <option value="windows-1252">Windows-1252 / Latin-1</option>
          </select>
        </label>
        <label className="field">
          Header row
          <input
            ref={headerInput}
            aria-describedby={confirmed ? undefined : "import-confirmation-state"}
            type="number"
            min="1"
            max="1000"
            placeholder="Detect automatically"
            value={headerRow}
            onChange={(e) => setHeaderRow(e.target.value)}
            onBlur={() => load()}
          />
        </label>
      </div>
      {currency === "EUR" && (
        <label className="field">
          Number format
          <select value={numberFormat} onChange={(event) => {
            setNumberFormat(event.target.value);
            resetConfirmation();
            setPreviewPage(0);
          }}>
            <option value="dot">Dot decimals — 1,234.56</option>
            <option value="comma">Comma decimals — 1.234,56</option>
          </select>
        </label>
      )}
      {loading && (
        <p className="helper">
          Reading CSV…
        </p>
      )}
      <label
        className="upload-zone"
        style={source ? { display: "none" } : undefined}
      >
        <Upload aria-hidden="true" size={28} />
        <strong>Choose a CSV file</strong>
        <p>Up to 5 MB · 10,000 rows</p>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,text/csv"
          onClick={(e) => {
            // Keep the loaded File separately, but let selecting the same
            // path fire change again. Cancel must not touch review state.
            e.currentTarget.value = "";
          }}
          onCancel={() => {
            (source ? changeButton : fileInput).current?.focus();
          }}
          onChange={(e) => {
            const selected = e.target.files[0];
            if (!selected) return;
            // Honor a row entered before the first file. Only replacements
            // redetect, including after an unsuccessful or unfinished load.
            const selectedHeader = file.current ? "" : headerRow;
            fileFocus.current = {
              origin: source ? changeButton.current : e.currentTarget,
              target: "review",
            };
            loadSettings.current = null;
            // Cancel never reaches this handler and keeps the whole review.
            setHeaderRow(selectedHeader);
            setDateOrder("");
            load(selected, encoding, selectedHeader);
          }}
        />
      </label>
      {source && (
        <>
          <div className="selected-file">
            <FileSpreadsheet aria-hidden="true" size={24} />
            <div>
              <strong>{source.name}</strong>
              <span>
                {source.rows.length} {source.rows.length === 1 ? "row" : "rows"}{" "}
                · header row {source.headerRow} · {source.encoding}
              </span>
            </div>
            <button
              ref={changeButton}
              className="text-button"
              aria-label="Change file"
              aria-describedby={confirmed ? undefined : "import-confirmation-state"}
              onClick={() => fileInput.current?.click()}
            >
              Change
            </button>
          </div>
          <h3
            ref={reviewHeading}
            className="import-review-heading"
            tabIndex={-1}
            aria-describedby={confirmed ? undefined : "import-confirmation-state"}
          >
            Review your columns
          </h3>
          {!fieldsReady && (
            <div className="alert error">
              Missing required columns: map date, description, and amount (or
              debit/credit) below. If your file does not contain these columns,
              choose another file.
            </div>
          )}
          {!!dateConflict && (
            <div className="alert error">
              {dateConflict}
            </div>
          )}
          <div className="form-grid">
            {[
              ["date", "Date *"],
              ["description", "Description *"],
              ["amount", "Signed amount"],
              ["debit", "Debit / money out"],
              ["credit", "Credit / money in"],
              ["type", "Type (optional)"],
              ["category", "Category (optional)"],
              ["currency", "Statement currency column"],
              ["reference", "Bank reference / transaction ID"],
              ["note", "Note / memo (optional)"],
            ].map(([key, label]) => (
              <label className="field" key={key}>
                {label}
                <select
                  aria-describedby={confirmed ? undefined : "import-confirmation-state"}
                  value={mapping[key] || ""}
                  onChange={(e) => {
                    setMapping({ ...mapping, [key]: e.target.value });
                    resetConfirmation();
                    setSkipInvalid(false);
                    setPreviewPage(0);
                  }}
                >
                  <option value="">Not used</option>
                  {source.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <p className="helper">
            A signed amount column takes priority over debit/credit columns.
            Bank reference is used for duplicate checks when supplied. Without a
            reference, matching date, description, amount and type are only
            possible duplicates.
          </p>
          <div className="form-grid">
            <label className="field">
              Bank format preset
              <select
                aria-describedby={confirmed ? undefined : "import-confirmation-state"}
                defaultValue=""
                onChange={(e) => preset(e.target.value)}
              >
                <option value="">Choose manually</option>
                <option value="vn">Vietnamese bank · day-first</option>
                <option value="us">US bank · month-first</option>
              </select>
            </label>
            <label className="field">
              Date order
              <select
                aria-describedby={confirmed ? undefined : "import-confirmation-state"}
                value={dateOrder}
                onChange={(e) => {
                  setDateOrder(e.target.value);
                  resetConfirmation();
                  setSkipInvalid(false);
                }}
              >
                <option value="">ISO dates only / choose an order</option>
                <option value="day">Day-first · DD/MM/YYYY</option>
                <option value="month">Month-first · MM/DD/YYYY</option>
              </select>
            </label>
          </div>
          {dates.ambiguous > 0 && (
            <div className="alert">
              {dates.ambiguous} {dates.ambiguous === 1 ? "date" : "dates"} could
              be read two ways. Choose the statement’s date order and check the
              preview before importing.
            </div>
          )}
          {currency === "VND" && (
            <p className="helper">
              VND supports 1.234.567 or 1,234,567 for thousands; amounts must be
              whole đồng. Other currencies use dot decimals and comma thousands.
            </p>
          )}
          <div className="import-options">
            <label>
              <input
                type="checkbox"
                checked={positiveExpenses}
                onChange={(e) => setPositiveExpenses(e.target.checked)}
              />
              Treat positive amounts as expenses (unless type is supplied)
            </label>
            <label>
              <input
                type="checkbox"
                checked={skipDuplicates}
                onChange={(e) => setSkipDuplicates(e.target.checked)}
              />
              Skip possible duplicates (review or include rows below)
            </label>
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                ref={confirmationInput}
                aria-describedby={confirmed ? undefined : "import-confirmation-state"}
                // Native disabling blurs the reviewed checkbox on a cross-tab
                // mismatch. Keep it focusable but prevent changes while blocked.
                aria-disabled={!!mismatched.length}
                onChange={(e) => {
                  if (mismatched.length) return;
                  if (e.target.checked) {
                    setReconfirmation(null);
                    setConfirmation({ currency, version: reviewVersion });
                  } else resetConfirmation();
                }}
              />
              I confirm these amounts are {currency}; no conversion is needed.
            </label>
          </div>
          {!!detected.length && (
            <p className="helper">
              Detected statement currencies: {detected.join(", ")}.
            </p>
          )}
          {!!mismatched.length && (
            <div className="alert error">
              Import blocked: {mismatched.join(", ")} does not match this{" "}
              {currency} ledger. Use a separate ledger/browser profile for that
              currency; changing the display currency will not convert existing
              entries.
            </div>
          )}
          {fieldsReady && dates.needsOrder && !dateOrder && (
            <div className="alert error">
              Choose day-first or month-first dates before previewing.
            </div>
          )}
          {!!unknown.length && (
            <div className="category-mapping">
              <h3>Map statement categories</h3>
              <p className="helper">
                These names are not in your ledger. Choose where each belongs
                before importing; custom categories can be added in Settings.
              </p>
              {unknown.map((name) => (
                <label className="field" key={name}>
                  {name}
                  <select
                    aria-label={"Map category " + name}
                    value={categoryMapping[name] || ""}
                    onChange={(e) =>
                      setCategoryMapping({
                        ...categoryMapping,
                        [name]: e.target.value,
                      })
                    }
                  >
                    <option value="">Choose a category</option>
                    {categoryNames.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          {!mapping.category && (
            <p className="helper">
              No category column selected: expenses use Other; income uses
              Salary (or Other if unavailable).
            </p>
          )}
          {!!result.invalid.length && (
            <div className="alert error">
              <strong>
                {result.invalid.length}{" "}
                {result.invalid.length === 1 ? "row" : "rows"} cannot be
                imported.
              </strong>
              <ul>
                {result.invalid.slice(0, 15).map((r) => (
                  <li key={r.row}>
                    Row {r.row}: {r.reason}
                  </li>
                ))}
              </ul>
              {result.invalid.length > 15 && (
                <p>
                  Review your file for the remaining{" "}
                  {result.invalid.length - 15} invalid{" "}
                  {result.invalid.length === 16 ? "row" : "rows"}.
                </p>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={skipInvalid}
                  onChange={(e) => setSkipInvalid(e.target.checked)}
                />
                Skip{" "}
                {result.invalid.length === 1
                  ? "this invalid row"
                  : "these invalid rows"}{" "}
                and import only the valid{" "}
                {result.valid.length === 1 ? "row" : "rows"}.
              </label>
            </div>
          )}
          {!!result.valid.length && (
            <>
              <h3 className="preview-heading">
                Review{" "}
                {Math.min(50, result.valid.length - previewPage * 50) === 1
                  ? "row"
                  : "rows"}{" "}
                {previewPage * 50 + 1}
                {result.valid.length - previewPage * 50 > 1 &&
                  `–${Math.min((previewPage + 1) * 50, result.valid.length)}`}{" "}
                of {result.valid.length}
              </h3>
              <div className="import-preview">
                {result.valid
                  .slice(previewPage * 50, (previewPage + 1) * 50)
                  .map((t) => {
                    const skipped =
                      skipDuplicates &&
                      duplicateRows.has(t.importRow) &&
                      !included.includes(t.importRow);
                    return (
                      <div
                        key={t.importRow}
                        className={skipped ? "skipped-row" : ""}
                      >
                        <span>
                          Row {t.importRow}
                          <br />
                          {t.date}
                        </span>
                        <div>
                          <strong>{t.description}</strong>
                          <small>
                            {t.category}
                            {t.reference ? " · Ref " + t.reference : ""}
                          </small>
                          {t.note && (
                            <small className="import-note">
                              Note: {t.note}
                            </small>
                          )}
                          {duplicateRows.has(t.importRow) && skipDuplicates && (
                            <label>
                              <input
                                type="checkbox"
                                checked={included.includes(t.importRow)}
                                onChange={(e) =>
                                  setIncluded(
                                    e.target.checked
                                      ? [...included, t.importRow]
                                      : included.filter(
                                          (r) => r !== t.importRow,
                                        ),
                                  )
                                }
                              />
                              {skipped
                                ? "Skipped: possible duplicate — include"
                                : "Included by choice"}
                            </label>
                          )}
                        </div>
                        <span>
                          {t.type === "expense" ? "−" : "+"}
                          {money(t.amount, currency)}
                        </span>
                      </div>
                    );
                  })}
              </div>
              {result.valid.length > 50 && (
                <div className="preview-pagination">
                  <button
                    className="secondary"
                    disabled={!previewPage}
                    onClick={() => setPreviewPage(previewPage - 1)}
                  >
                    Previous rows
                  </button>
                  <button
                    className="secondary"
                    disabled={(previewPage + 1) * 50 >= result.valid.length}
                    onClick={() => setPreviewPage(previewPage + 1)}
                  >
                    Next rows
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      <div className="modal-actions import-actions">
        <div className="import-totals">
          <div
            className="import-live-summary"
            aria-busy={loading}
          >
            {source && !fieldsReady && (
              <span className="error-text">
                Missing required columns — review the mappings above.
              </span>
            )}
            {!!dateConflict && (
              <span className="error-text">
                Date order conflicts with this file; change it before importing.
              </span>
            )}
            <strong>
              {incoming.length} ready ·{" "}
              {skipDuplicates ? result.valid.length - incoming.length : 0} skipped
            </strong>
            <span>
              Money in {money(income, currency)} · Money out{" "}
              {money(expenses, currency)}
            </span>
          </div>
          {/* The modal live region announces this; keep the visual hint quiet. */}
          {!confirmed && source && (
            <span id="import-currency-hint" aria-hidden="true">
              {currencyHint}
            </span>
          )}
        </div>
        <button
          className="secondary"
          onClick={() =>
            document
              .querySelector("dialog .modal-heading .icon-button")
              ?.click()
          }
        >
          Cancel
        </button>
        <button
          className="primary"
          ref={importButton}
          disabled={!canImport}
          onClick={() =>
            onImport(
              incoming.map(({ importRow, ...t }) => t),
              new Set(
                incoming
                  .filter(
                    (t) => !skipDuplicates || included.includes(t.importRow),
                  )
                  .map((t) => t.id),
              ),
              confirmation?.currency,
              confirmation?.version,
            )
          }
        >
          <Check aria-hidden="true" size={16} />
          Import {incoming.length || ""}{" "}
          {incoming.length === 1 ? "transaction" : "transactions"}
        </button>
      </div>
    </Modal>
  );
}
