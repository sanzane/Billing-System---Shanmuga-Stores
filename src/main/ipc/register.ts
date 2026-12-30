import { app, dialog, ipcMain, shell, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { getDb, getDbPath } from '../db/database'
import { dataPaths } from '../paths'
import { getSettings, setSettings } from '../services/settings'
import { getDashboardSummary } from '../services/dashboard'
import { createBackup, listBackups, restoreBackup, validateBackup } from '../services/backup'
import { listPrinters, previewInvoice, printInvoice, resolveInvoiceDir, saveInvoicePdf } from '../services/printer'
import { exportTableCsv } from '../services/csv'
import { adjustStock, createCategory, listCategories, listProducts, listStockMovements, saveProduct } from '../services/products'
import { getCustomerStatement, getSupplierStatement, listCustomers, listSuppliers, saveCustomer, saveSupplier } from '../services/parties'
import { cancelInvoice, createInvoice, getInvoiceDetail, listInvoices } from '../services/invoices'
import { cancelPurchase, createPurchase, getPurchaseDetail, listPurchases } from '../services/purchases'
import { createPayment, listPayments } from '../services/payments'
import { deleteExpense, listExpenses, saveExpense } from '../services/expenses'
import { getReportSummary } from '../services/reports'
import type { ChannelName, IpcChannels, PrintOptions } from '@shared/ipc'

type Handler<K extends ChannelName> = (...args: IpcChannels[K]['args']) => IpcChannels[K]['result'] | Promise<IpcChannels[K]['result']>

function handle<K extends ChannelName>(channel: K, fn: Handler<K>): void {
  ipcMain.handle(channel, async (_e, ...args) => fn(...(args as IpcChannels[K]['args'])))
}

const isInt = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0
function checkPrintOptions(o: PrintOptions): void {
  const m = o?.marginsMm
  if (!o || !m || ![m.top, m.right, m.bottom, m.left].every((x) => Number.isFinite(x) && x >= 0 && x <= 50)) throw new Error('Invalid margins')
  if (!Number.isFinite(o.scalePercent) || o.scalePercent < 25 || o.scalePercent > 200) throw new Error('Invalid scale')
  if (!Number.isFinite(o.copies)) throw new Error('Invalid copies')
}

export function registerIpc(): void {
  const paths = dataPaths()

  handle('app:info', () => ({
    name: app.getName(), version: app.getVersion(), userDataPath: paths.root, databasePath: getDbPath(),
    schemaVersion: getDb().pragma('user_version', { simple: true }) as number,
    journalMode: String(getDb().pragma('journal_mode', { simple: true })),
    backupDir: paths.backups, invoiceDir: paths.invoices, electron: process.versions.electron
  }))
  handle('dashboard:summary', () => getDashboardSummary())
  handle('settings:get', () => getSettings())
  handle('settings:set', (patch) => setSettings(patch))
  handle('settings:pick-pdf-dir', async () => {
    const win = BrowserWindow.getFocusedWindow()
    const opts = {
      title: 'Choose folder for saved invoice PDFs',
      defaultPath: resolveInvoiceDir(),
      properties: ['openDirectory' as const, 'createDirectory' as const]
    }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled || !r.filePaths[0]) return null
    const chosen = r.filePaths[0]
    setSettings({ pdf_output_dir: chosen })
    return chosen
  })

  handle('backup:list', () => listBackups())
  handle('backup:create', () => createBackup('manual'))
  handle('backup:validate', (p) => validateBackup(p))
  handle('backup:restore-pick', async () => {
    const win = BrowserWindow.getFocusedWindow()
    const openOpts = {
      title: 'Choose a backup file to restore', defaultPath: paths.backups,
      filters: [{ name: 'Database backup', extensions: ['db'] }], properties: ['openFile' as const]
    }
    const pick = win ? await dialog.showOpenDialog(win, openOpts) : await dialog.showOpenDialog(openOpts)
    if (pick.canceled || !pick.filePaths[0]) return { restored: false, message: 'Cancelled' }
    const file = pick.filePaths[0]
    const v = validateBackup(file)
    if (!v.ok) return { restored: false, message: v.message }
    const boxOpts = {
      type: 'warning' as const, buttons: ['Restore', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'Replace all current data with this backup?',
      detail: 'A safety backup of the current data is taken first. Anything entered after this backup was made will be replaced.'
    }
    const confirm = win ? await dialog.showMessageBox(win, boxOpts) : await dialog.showMessageBox(boxOpts)
    if (confirm.response !== 0) return { restored: false, message: 'Cancelled' }
    await restoreBackup(file)
    return { restored: true, message: 'Backup restored. Current data was saved as a "pre-restore" backup first.' }
  })

  handle('printers:list', () => listPrinters())
  handle('invoice:print', async (id, opts) => {
    if (!isInt(id)) throw new Error('Invalid invoice')
    checkPrintOptions(opts)
    await printInvoice(id, opts)
    return { ok: true, message: 'Sent to printer' }
  })
  handle('invoice:preview', async (id) => {
    if (!isInt(id)) throw new Error('Invalid invoice')
    return { pdfPath: await previewInvoice(id) }
  })
  handle('invoice:save-pdf', async (id) => {
    if (!isInt(id)) throw new Error('Invalid invoice')
    return { pdfPath: await saveInvoicePdf(id) }
  })

  handle('export:csv', async (table) => {
    const win = BrowserWindow.getFocusedWindow()
    const saveOpts = {
      title: `Export ${table}`, defaultPath: join(paths.exports, `${table}-${new Date().toISOString().slice(0, 10)}.csv`),
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    }
    const r = win ? await dialog.showSaveDialog(win, saveOpts) : await dialog.showSaveDialog(saveOpts)
    if (r.canceled || !r.filePath) return null
    return { path: r.filePath, rows: exportTableCsv(table, r.filePath) }
  })

  handle('shell:open-folder', async (which) => {
    const dir = which === 'backups' ? paths.backups : which === 'invoices' ? resolveInvoiceDir() : join(paths.root, 'data')
    await shell.openPath(dir)
  })

  /* Categories & Products */
  handle('categories:list', () => listCategories())
  handle('categories:create', (name) => createCategory(name))
  handle('products:list', (search, includeInactive) => listProducts(search, includeInactive))
  handle('products:save', (input) => saveProduct(input))
  handle('products:adjust-stock', (productId, qtyChange, reason) => {
    if (!isInt(productId)) throw new Error('Invalid product')
    return adjustStock(productId, qtyChange, reason)
  })
  handle('products:movements', (productId) => {
    if (!isInt(productId)) throw new Error('Invalid product')
    return listStockMovements(productId)
  })

  /* Customers & Suppliers */
  handle('customers:list', (search, includeInactive) => listCustomers(search, includeInactive))
  handle('customers:save', (input) => saveCustomer(input))
  handle('customers:statement', (id) => {
    if (!isInt(id)) throw new Error('Invalid customer')
    return getCustomerStatement(id)
  })
  handle('suppliers:list', (search, includeInactive) => listSuppliers(search, includeInactive))
  handle('suppliers:save', (input) => saveSupplier(input))
  handle('suppliers:statement', (id) => {
    if (!isInt(id)) throw new Error('Invalid supplier')
    return getSupplierStatement(id)
  })

  /* Invoices */
  handle('invoices:list', (filter) => listInvoices(filter))
  handle('invoices:get', (id) => {
    if (!isInt(id)) throw new Error('Invalid invoice')
    return getInvoiceDetail(id)
  })
  handle('invoices:create', (input) => createInvoice(input))
  handle('invoices:cancel', (id, reason) => {
    if (!isInt(id)) throw new Error('Invalid invoice')
    return cancelInvoice(id, reason)
  })

  /* Purchases */
  handle('purchases:list', (search) => listPurchases(search))
  handle('purchases:get', (id) => {
    if (!isInt(id)) throw new Error('Invalid purchase')
    return getPurchaseDetail(id)
  })
  handle('purchases:create', (input) => createPurchase(input))
  handle('purchases:cancel', (id, reason) => {
    if (!isInt(id)) throw new Error('Invalid purchase')
    return cancelPurchase(id, reason)
  })

  /* Payments */
  handle('payments:list', (filter) => listPayments(filter))
  handle('payments:create', (input) => createPayment(input))

  /* Expenses */
  handle('expenses:list', (filter) => listExpenses(filter))
  handle('expenses:save', (input) => saveExpense(input))
  handle('expenses:delete', (id) => {
    if (!isInt(id)) throw new Error('Invalid expense')
    deleteExpense(id)
  })

  /* Reports */
  handle('reports:summary', (fromDate, toDate) => getReportSummary(fromDate, toDate))
}
