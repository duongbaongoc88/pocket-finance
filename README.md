# Pocket Finance

A responsive, browser-local personal finance app. Built with React and Vite, served with a small Node production server. Includes a separate demo ledger, transaction editing, category budgets by month, CSV import mapping and validation, CSV export, and JSON backup/restore.

## Run

Requires Node 22 or newer.

```sh
npm ci
npm run dev
```

## Production

```sh
npm test
npm run build
PORT=3000 npm start
```

## Data and privacy

- Transactions and budgets stay in IndexedDB in each browser. The server receives no finance data. No login, bank connection, analytics, external fonts, or cloud sync is included.
- The first launch opens clearly labeled sample data. “Start my own ledger” switches to an empty personal ledger; demo and personal data are stored separately.
- Clearing site/browser data removes the ledger. Export JSON backups to preserve or transfer it. Download notices confirm only a request, not a saved file; check that the file was saved before clearing or replacing data. CSV exports contain all transactions, not budgets.
- A ledger uses one currency. Changing currency changes formatting only and does not convert values.
- CSV finds bank table headers below preambles and supports UTF-8 and BOM-tagged UTF-16; Windows-1258 and Windows-1252 / Latin-1 can be chosen explicitly. Vietnamese debit/credit headers auto-map. Non-ISO dates require an explicit date order. Currency mismatches block import; otherwise users confirm the ledger currency before saving. VND supports dot or comma thousands; other manual entries use dot decimals. EUR CSVs have an explicit Number format selector for comma decimals with optional dot thousands. Changing that selector requires fresh currency confirmation. Unknown categories must be mapped, invalid rows require explicit skip consent, and reference-based duplicates are marked with per-row overrides.
- Tabs synchronize saved changes and merge independent edits. Concurrent edits to the same record are rejected. Each authoritative read, currency-consent check and write runs in one IndexedDB transaction. Web Locks additionally coordinate upgrading clients; they are not required for transactional correctness. Partially unreadable saved data is salvaged read-only, preserving the original bytes; export the original and confirm that the file was saved before explicitly accepting recovery, or restore a valid backup.
- Existing localStorage data migrates automatically, without changing the backup format. During migration the old key holds the exact original bytes inside an upgrade guard; interrupted copies can resume, and concurrent tabs adopt one committed copy. After commit that key contains only a change signal, never an authoritative ledger. Reload already-open old-version tabs before editing: the upgrade guard makes those clients read-only. Pre-upgrade JSON backups still restore normally.
- Delete and whole-import Undo actions stay available in the current page until used or dismissed; reloading, closing the tab, or replacing/recovering the ledger clears them, including replacements in another tab. A notice explains when another tab clears pending Undo. Delete Undo follows later category renames and the replacement chosen when a category is removed. A ledger identity is checked under the storage lock before an old action can write. Undo history collapses when changing pages or months. Notifications occupy a separate dock; page content and history scroll independently without covering each other. Dirty transaction, budget and import dialogs ask before closing. Settings supports adding, renaming and removing categories without discarding transaction or budget amounts; Other remains the fallback. Budgets can fill missing limits from the previous month, and rapid transaction entry can keep the date and category.
- Home-screen icons and a manifest are included. No service worker is registered because the deployment proxy does not support it; offline availability is not promised.

### Draft and category safety

- Restoring/resetting a ledger invalidates open category reviews, even when the replacement has identical contents. Cancel and reopen the review against current transactions and budgets. A pre-restore Add draft stays open and needs explicit review/confirmation before it can enter the replacement ledger; the check also runs inside the canonical write transaction.
- Conflicting transaction edits retain the unsaved draft and explain how to keep its changes; they never overwrite the other tab's saved row.
- Category deletion/merge offers session-local Undo for original category assignments and affected monthly limits, preserving unrelated newer entries and budgets. Undo refuses affected-row/budget edits, reuse of the deleted category name, later category-history changes, currency changes or ledger replacement. Reload clears Undo. Undoing a merge rolls back that category-history checkpoint; transaction Undo created after it may need a fresh review and is safely refused if its checkpoint is no longer present.
- The branding footer scrolls at the end of the content. Transaction commit actions and Close sit at the top of the editor over the existing workspace header's noninteractive area, avoiding click-through without reserving an extra footer band or guessing pointer timing/distance. The header stays visible while page content scrolls; Settings is in the sidebar/bottom navigation.
- Escape is handled before native dialog cancellation, so a rapid pair opens then cancels the discard prompt without losing the reviewed draft or focus. A held Escape does not repeatedly toggle the prompt.
- Budgets show categories with configured limits first, preserving category order within each group. The phone intro is compact so the first configured limit and progress are visible without scrolling.

## Deployment

Hosted as a Devin App from the managing session. Visits can wake a sleeping session; archiving or ending the session takes the app offline. Keep the managing session available for the deployed app. Source is committed locally; this workspace currently has no connected remote repository.
