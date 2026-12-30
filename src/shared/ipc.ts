/** Single source of truth for IPC: channel names + typed signatures. */
export interface AppInfo {
  name: string
  version: string
  userDataPath: string
  databasePath: string
  schemaVersion: number
  journalMode: string
  backupDir: string
  invoiceDir: string
  electron: string
}

export interface DashboardSummary {
  date: string
  salesPaise: number
  invoiceCount: number
  collectedPaise: number
  outstandingPaise: number
  expensesPaise: number
  grossProfitPaise: number
  lowStock: { id: number; name: string; stockQty: number; minStock: number; unit: string }[]
  recent: {
    id: number
    kind: 'invoice' | 'payment' | 'expense'
    label: string
    amountPaise: number
    at: string
  }[]
}

export interface BackupInfo {
  fileName: string
  path: string
  sizeBytes: number
  createdAt: string
  kind: 'auto' | 'manual' | 'pre-restore'
}

export interface BackupValidation {
  ok: boolean
  message: string
  schemaVersion?: number
}

export interface PrinterInfo {
  name: string
  displayName: string
  isDefault: boolean
  status: number
}

export interface PrintOptions {
  printerName?: string // chosen by the user; never hardcoded
  copies: number
  marginsMm: { top: number; right: number; bottom: number; left: number }
  scalePercent: number
  silent: boolean
}

export type SettingsMap = Record<string, string>
export type ExportTable = 'products' | 'customers' | 'suppliers' | 'invoices' | 'expenses' | 'stock_movements' | 'payments'
export type PaymentMethod = 'cash' | 'upi' | 'bank' | 'cheque' | 'other'
export type TaxMode = 'none' | 'cgst_sgst' | 'igst'

/* ---------- Categories & Products ---------- */
export interface Category {
  id: number
  name: string
}

export interface ProductUnit {
  id?: number
  unitName: string
  factorToBase: number
  retailPricePaise: number | null
  wholesalePricePaise: number | null
  isDefaultSale: boolean
}

export interface Product {
  id: number
  name: string
  sku: string | null
  categoryId: number | null
  categoryName: string | null
  supplierId: number | null
  supplierName: string | null
  baseUnit: string
  purchasePricePaise: number
  retailPricePaise: number
  wholesalePricePaise: number
  gstRateBp: number
  hsnCode: string | null
  stockQty: number
  minStock: number
  notes: string | null
  isActive: boolean
  units: ProductUnit[]
}

export interface ProductInput {
  id?: number
  name: string
  sku?: string | null
  categoryId?: number | null
  supplierId?: number | null
  baseUnit: string
  purchasePricePaise: number
  retailPricePaise: number
  wholesalePricePaise: number
  gstRateBp: number
  hsnCode?: string | null
  minStock: number
  openingStock?: number
  notes?: string | null
  isActive?: boolean
  units: ProductUnit[]
}

export interface StockMovement {
  id: number
  productId: number
  movementType: 'opening' | 'purchase' | 'sale' | 'sale_return' | 'purchase_return' | 'adjustment'
  qtyChangeBase: number
  unitCostPaise: number | null
  referenceType: 'invoice' | 'purchase' | null
  referenceId: number | null
  reason: string | null
  createdAt: string
}

/* ---------- Customers & Suppliers ---------- */
export interface Customer {
  id: number
  name: string
  phone: string | null
  email: string | null
  address: string | null
  stateCode: string | null
  gstin: string | null
  customerType: 'retail' | 'wholesale'
  openingBalancePaise: number
  outstandingPaise: number
  notes: string | null
  isActive: boolean
}

export interface CustomerInput {
  id?: number
  name: string
  phone?: string | null
  email?: string | null
  address?: string | null
  stateCode?: string | null
  gstin?: string | null
  customerType: 'retail' | 'wholesale'
  openingBalancePaise: number
  notes?: string | null
  isActive?: boolean
}

export interface Supplier {
  id: number
  name: string
  phone: string | null
  email: string | null
  address: string | null
  stateCode: string | null
  gstin: string | null
  openingBalancePaise: number
  payablePaise: number
  notes: string | null
  isActive: boolean
}

export interface SupplierInput {
  id?: number
  name: string
  phone?: string | null
  email?: string | null
  address?: string | null
  stateCode?: string | null
  gstin?: string | null
  openingBalancePaise: number
  notes?: string | null
  isActive?: boolean
}

export interface StatementEntry {
  date: string
  kind: string
  reference: string
  debitPaise: number
  creditPaise: number
  balancePaise: number
}

/* ---------- Invoices / Billing ---------- */
export interface InvoiceItemInput {
  productId: number | null
  productName: string
  sku?: string | null
  hsnCode?: string | null
  unitName: string
  quantity: number
  factorToBase: number
  unitPricePaise: number
  discountPaise: number
  gstRateBp: number
}

export interface InvoiceCreateInput {
  invoiceDate: string
  customerId: number | null
  customerName: string
  customerPhone?: string | null
  customerAddress?: string | null
  customerGstin?: string | null
  customerStateCode?: string | null
  taxMode: TaxMode
  discountPaise: number
  notes?: string | null
  items: InvoiceItemInput[]
  paymentAmountPaise: number
  paymentMethod: PaymentMethod
  paymentReference?: string | null
}

export interface InvoiceSummary {
  id: number
  invoiceNo: string
  invoiceDate: string
  customerId: number | null
  customerName: string
  customerPhone: string | null
  taxMode: TaxMode
  grandTotalPaise: number
  amountPaidPaise: number
  paymentStatus: 'unpaid' | 'partial' | 'paid'
  status: 'final' | 'cancelled'
  printCount: number
  createdAt: string
}

export interface InvoiceItemDetail {
  id: number
  lineNo: number
  productId: number | null
  productName: string
  sku: string | null
  hsnCode: string | null
  unitName: string
  quantity: number
  factorToBase: number
  unitPricePaise: number
  costPricePaise: number
  discountPaise: number
  taxablePaise: number
  gstRateBp: number
  cgstPaise: number
  sgstPaise: number
  igstPaise: number
  lineTotalPaise: number
}

export interface InvoiceDetail extends InvoiceSummary {
  fiscalYear: string
  seq: number
  customerAddress: string | null
  customerGstin: string | null
  customerStateCode: string | null
  subtotalPaise: number
  discountPaise: number
  taxablePaise: number
  cgstPaise: number
  sgstPaise: number
  igstPaise: number
  roundOffPaise: number
  notes: string | null
  pdfPath: string | null
  items: InvoiceItemDetail[]
  payments: PaymentRecord[]
}

export interface InvoiceFilter {
  search?: string
  fromDate?: string
  toDate?: string
  status?: 'all' | 'final' | 'cancelled'
  paymentStatus?: 'all' | 'unpaid' | 'partial' | 'paid'
}

/* ---------- Purchases ---------- */
export interface PurchaseItemInput {
  productId: number | null
  productName: string
  unitName: string
  quantity: number
  factorToBase: number
  unitCostPaise: number
  gstRateBp: number
}

export interface PurchaseCreateInput {
  supplierId: number | null
  supplierName: string
  supplierBillNo?: string | null
  purchaseDate: string
  notes?: string | null
  items: PurchaseItemInput[]
  paymentAmountPaise: number
  paymentMethod: PaymentMethod
  paymentReference?: string | null
}

export interface PurchaseSummary {
  id: number
  supplierId: number | null
  supplierName: string
  supplierBillNo: string | null
  purchaseDate: string
  subtotalPaise: number
  taxPaise: number
  totalPaise: number
  amountPaidPaise: number
  paymentStatus: 'unpaid' | 'partial' | 'paid'
  status: 'final' | 'cancelled'
  notes: string | null
  createdAt: string
}

export interface PurchaseItemDetail {
  id: number
  productId: number | null
  productName: string
  unitName: string
  quantity: number
  factorToBase: number
  unitCostPaise: number
  gstRateBp: number
  taxPaise: number
  lineTotalPaise: number
}

export interface PurchaseDetail extends PurchaseSummary {
  items: PurchaseItemDetail[]
  payments: PaymentRecord[]
}

/* ---------- Payments ---------- */
export interface PaymentRecord {
  id: number
  direction: 'in' | 'out'
  customerId: number | null
  customerName: string | null
  supplierId: number | null
  supplierName: string | null
  invoiceId: number | null
  invoiceNo: string | null
  purchaseId: number | null
  method: PaymentMethod
  amountPaise: number
  paymentDate: string
  reference: string | null
  notes: string | null
  createdAt: string
}

export interface PaymentCreateInput {
  direction: 'in' | 'out'
  customerId?: number | null
  supplierId?: number | null
  invoiceId?: number | null
  purchaseId?: number | null
  method: PaymentMethod
  amountPaise: number
  paymentDate: string
  reference?: string | null
  notes?: string | null
}

export interface PaymentFilter {
  direction?: 'all' | 'in' | 'out'
  method?: 'all' | PaymentMethod
  fromDate?: string
  toDate?: string
}

/* ---------- Expenses ---------- */
export interface ExpenseRecord {
  id: number
  expenseDate: string
  category: string
  description: string | null
  amountPaise: number
  method: PaymentMethod
  createdAt: string
}

export interface ExpenseInput {
  id?: number
  expenseDate: string
  category: string
  description?: string | null
  amountPaise: number
  method: PaymentMethod
}

export interface ExpenseFilter {
  fromDate?: string
  toDate?: string
  category?: string
}

/* ---------- Reports ---------- */
export interface ReportSummary {
  fromDate: string
  toDate: string
  salesCount: number
  subtotalPaise: number
  discountPaise: number
  taxablePaise: number
  cgstPaise: number
  sgstPaise: number
  igstPaise: number
  totalSalesPaise: number
  collectedInPaise: number
  totalPurchasesPaise: number
  paidOutPaise: number
  totalExpensesPaise: number
  costOfGoodsPaise: number
  grossProfitPaise: number
  netProfitPaise: number
  gstBreakdown: { rateBp: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number }[]
  topProducts: { productName: string; qtyBase: number; salesPaise: number; profitPaise: number }[]
  lowStock: { id: number; name: string; stockQty: number; minStock: number; unit: string; valuePaise: number }[]
  stockValuePaise: number
  receivablesPaise: number
  payablesPaise: number
  outstandingCustomers: { id: number; name: string; phone: string | null; balancePaise: number }[]
  outstandingSuppliers: { id: number; name: string; phone: string | null; balancePaise: number }[]
}

export interface IpcChannels {
  'app:info': { args: []; result: AppInfo }
  'dashboard:summary': { args: []; result: DashboardSummary }
  'settings:get': { args: []; result: SettingsMap }
  'settings:set': { args: [SettingsMap]; result: SettingsMap }
  'settings:pick-pdf-dir': { args: []; result: string | null }
  'backup:list': { args: []; result: BackupInfo[] }
  'backup:create': { args: []; result: BackupInfo }
  'backup:validate': { args: [string]; result: BackupValidation }
  'backup:restore-pick': { args: []; result: { restored: boolean; message: string } }
  'printers:list': { args: []; result: PrinterInfo[] }
  'invoice:print': { args: [number, PrintOptions]; result: { ok: boolean; message: string } }
  'invoice:preview': { args: [number]; result: { pdfPath: string } }
  'invoice:save-pdf': { args: [number]; result: { pdfPath: string } }
  'export:csv': { args: [ExportTable]; result: { path: string; rows: number } | null }
  'shell:open-folder': { args: ['data' | 'backups' | 'invoices']; result: void }

  'categories:list': { args: []; result: Category[] }
  'categories:create': { args: [string]; result: Category }
  'products:list': { args: [string?, boolean?]; result: Product[] }
  'products:save': { args: [ProductInput]; result: Product }
  'products:adjust-stock': { args: [number, number, string]; result: Product }
  'products:movements': { args: [number]; result: StockMovement[] }

  'customers:list': { args: [string?, boolean?]; result: Customer[] }
  'customers:save': { args: [CustomerInput]; result: Customer }
  'customers:statement': { args: [number]; result: StatementEntry[] }

  'suppliers:list': { args: [string?, boolean?]; result: Supplier[] }
  'suppliers:save': { args: [SupplierInput]; result: Supplier }
  'suppliers:statement': { args: [number]; result: StatementEntry[] }

  'invoices:list': { args: [InvoiceFilter?]; result: InvoiceSummary[] }
  'invoices:get': { args: [number]; result: InvoiceDetail }
  'invoices:create': { args: [InvoiceCreateInput]; result: InvoiceDetail }
  'invoices:cancel': { args: [number, string]; result: InvoiceDetail }

  'purchases:list': { args: [string?]; result: PurchaseSummary[] }
  'purchases:get': { args: [number]; result: PurchaseDetail }
  'purchases:create': { args: [PurchaseCreateInput]; result: PurchaseDetail }
  'purchases:cancel': { args: [number, string]; result: PurchaseDetail }

  'payments:list': { args: [PaymentFilter?]; result: PaymentRecord[] }
  'payments:create': { args: [PaymentCreateInput]; result: PaymentRecord }

  'expenses:list': { args: [ExpenseFilter?]; result: ExpenseRecord[] }
  'expenses:save': { args: [ExpenseInput]; result: ExpenseRecord }
  'expenses:delete': { args: [number]; result: void }

  'reports:summary': { args: [string, string]; result: ReportSummary }
}

export type ChannelName = keyof IpcChannels
export const IPC_CHANNELS: ChannelName[] = [
  'app:info', 'dashboard:summary', 'settings:get', 'settings:set', 'settings:pick-pdf-dir', 'backup:list', 'backup:create',
  'backup:validate', 'backup:restore-pick', 'printers:list', 'invoice:print', 'invoice:preview',
  'invoice:save-pdf', 'export:csv', 'shell:open-folder',
  'categories:list', 'categories:create', 'products:list', 'products:save', 'products:adjust-stock', 'products:movements',
  'customers:list', 'customers:save', 'customers:statement',
  'suppliers:list', 'suppliers:save', 'suppliers:statement',
  'invoices:list', 'invoices:get', 'invoices:create', 'invoices:cancel',
  'purchases:list', 'purchases:get', 'purchases:create', 'purchases:cancel',
  'payments:list', 'payments:create',
  'expenses:list', 'expenses:save', 'expenses:delete',
  'reports:summary'
]

export type RendererApi = {
  invoke<K extends ChannelName>(channel: K, ...args: IpcChannels[K]['args']): Promise<IpcChannels[K]['result']>
}
