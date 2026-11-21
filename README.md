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

- Transactions and budgets stay in localStorage in each browser. The server receives no finance data. No login, bank connection, analytics, external fonts, or cloud sync is included.
- The first launch opens clearly labeled sample data. “Start my own ledger” switches to an empty personal ledger; demo and personal data are stored separately.
- Clearing site/browser data removes the ledger. Export JSON backups to preserve or transfer it. CSV exports contain all transactions, not budgets.
- A ledger uses one currency. Changing currency changes formatting only and does not convert values.
- CSV expects a header row, a date, a description, and a signed amount or debit/credit columns. Import supports manual column mapping, date order selection, invalid-row feedback, and optional duplicate skipping. Dot decimals and comma thousands are accepted. Duplicate detection uses date, case-insensitive description, amount, and type; users can disable skipping for legitimate repeated transactions.
- Home-screen icons and a manifest are included. No service worker is registered because the deployment proxy does not support it; offline availability is not promised.

## Deployment

Hosted as a Devin App from the managing session. Visits can wake a sleeping session; archiving or ending the session takes the app offline. Keep the managing session available for the deployed app. Source is committed locally; this workspace currently has no connected remote repository.
