# Sri Shanmuga Stores — Billing & Inventory (GPSCo)

Offline-first Windows desktop app: Electron + React + TypeScript + Vite + Tailwind + SQLite (better-sqlite3).
All data stays on the PC. No cloud services. **Status: foundation only** — see "What works / what doesn't".

## Run it
Requires Node.js 20+ (developed on Node 24) and Windows 10/11.

```powershell
npm install          # better-sqlite3 ships N-API prebuilds; no C++ compiler needed
npm run dev          # Electron + hot-reloading UI
npm test             # vitest (money, schema, stock ledger, backup/restore, CSV)
npm run typecheck    # strict TS for main/preload and renderer
npm run build        # typecheck + production build into out/
npm run package:dir  # unpacked app in release/win-unpacked
npm run package      # NSIS installer in release/
```

## Where data lives
Electron `userData`. `src/main/index.ts` currently sets it to `D:\SriShanmugaData` when a D: drive exists, else
`%APPDATA%\sri-shanmuga-stores`; set env `SHANMUGA_DATA_DIR` to override.
Inside: `data\shanmuga.db` (SQLite, WAL), `backups\`, `invoices\` (PDFs), `exports\`.

## Architecture
```
src/main        Electron main process (only place that touches SQLite)
  db/           migrations.ts (versioned schema via PRAGMA user_version), database.ts
  services/     settings, dashboard, backup, printer, csv
  ipc/          typed handler registration
src/preload     contextBridge: exposes window.api.invoke(channel, ...) for a fixed allow-list
src/shared      ipc.ts (channel names + types), money.ts (paise/GST helpers) — used by both sides
src/renderer    React UI (HashRouter): components/, pages/, lib/
tests/          vitest
resources/      assets placeholder (add build/icon.ico before shipping)
```
Security: `contextIsolation`, `sandbox`, no `nodeIntegration`, CSP, navigation/new-window blocked, IPC allow-listed.

## Technical decisions
- **Money**: integer paise everywhere; GST rates in basis points (1800 = 18%). Helpers in `src/shared/money.ts`.
- **Stock**: `stock_movements` is an append-only ledger (UPDATE/DELETE rejected by trigger; adjustments require a reason).
  `products.stock_qty` is updated only by a trigger on ledger inserts. Quantities are REAL in the product's base unit.
- **History**: invoices store customer/seller snapshots; invoice_items store name/SKU/HSN/price/cost snapshots, so editing or
  deleting a product never changes old bills.
- **Migrations**: append to `src/main/db/migrations.ts`; never edit a shipped one. An older app refuses a newer database.
- **Backups**: SQLite online backup API (WAL-safe), written as a single file, integrity-checked. Automatic backup at startup
  (max once/20 h, keeps 14). Restore validates, saves a `pre-restore` copy, then swaps the DB.
- **Printing**: no printer name is hardcoded; the user picks from installed printers (or the system default). Printing only
  works for invoices already saved in the database, and a PDF copy is stored first.

## What works / what doesn't
Works (tested): schema + migrations, dashboard figures from SQLite, settings (company details, print defaults),
manual/auto backup, validation, restore, CSV export, printer listing, navigation.

Not built yet: billing, products, customers, suppliers, purchases, payments, expenses, reports screens (placeholders say so);
the code that *creates* invoices (numbering, GST calc, stock deduction in one transaction).
Printer service code exists but the print/PDF path has not been run end-to-end, as there are no invoices to print yet and it has
not been tried on the HP Smart Tank 585. Installer: unsigned, default Electron icon.
