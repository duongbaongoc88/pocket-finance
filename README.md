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
- CSV finds bank table headers below preambles and supports UTF-8 and BOM-tagged UTF-16; Windows-1258 can be chosen explicitly. Non-ISO dates require an explicit date order. Currency mismatches block import; otherwise users confirm the ledger currency before saving. VND supports dot or comma thousands; other currencies use dot decimals. Unknown categories must be mapped, invalid rows require explicit skip consent, and reference-based duplicates are marked with per-row overrides.
- Tabs synchronize saved changes and merge independent edits. Concurrent edits to the same record are rejected. Each authoritative read, currency-consent check and write runs in one IndexedDB transaction. Web Locks additionally coordinate upgrading clients; they are not required for transactional correctness. Partially unreadable saved data is salvaged read-only, preserving the original bytes; export the original and confirm that the file was saved before explicitly accepting recovery, or restore a valid backup.
- Existing localStorage data migrates automatically, without changing the backup format. During migration the old key holds the exact original bytes inside an upgrade guard; interrupted copies can resume, and concurrent tabs adopt one committed copy. After commit that key contains only a change signal, never an authoritative ledger. Reload already-open old-version tabs before editing: the upgrade guard makes those clients read-only. Pre-upgrade JSON backups still restore normally.
- Delete and whole-import Undo actions stay available in the current page until used or dismissed; reloading, closing the tab, or replacing/recovering the ledger clears them, including replacements in another tab. A notice explains when another tab clears pending Undo. Delete Undo follows later category renames and the replacement chosen when a category is removed. A ledger identity is checked under the storage lock before an old action can write. Undo history collapses when changing pages or months. Notifications occupy a separate dock; page content and history scroll independently without covering each other. Dirty transaction, budget and import dialogs ask before closing. Settings supports adding, renaming and removing categories without discarding transaction or budget amounts; Other remains the fallback. Budgets can fill missing limits from the previous month, and rapid transaction entry can keep the date and category.
- Home-screen icons and a manifest are included. No service worker is registered because the deployment proxy does not support it; offline availability is not promised.

## Deployment

Hosted as a Devin App from the managing session. Visits can wake a sleeping session; archiving or ending the session takes the app offline. Keep the managing session available for the deployed app. Source is committed locally; this workspace currently has no connected remote repository.
