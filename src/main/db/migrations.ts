/**
 * Migration-ready schema. Each migration runs once, in order, inside a transaction;
 * the applied version is stored in PRAGMA user_version. NEVER edit a shipped migration —
 * append a new one.
 *
 * Conventions:
 *  - Money: INTEGER paise. GST rates: INTEGER basis points (1800 = 18%).
 *  - Quantities: REAL, in the unit named on the row; stock is held in the product's base unit.
 *  - Timestamps: ISO-8601 UTC text. Business dates (invoice_date etc.): local 'YYYY-MM-DD'.
 */
export interface Migration { version: number; name: string; sql: string }

const TS = `created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))`

export const migrations: Migration[] = [
  {
    version: 1,
    name: 'initial schema',
    sql: `
CREATE TABLE settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, ${TS}
);

CREATE TABLE suppliers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT,
  state_code TEXT, gstin TEXT, opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  notes TEXT, is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)), ${TS}
);
CREATE INDEX idx_suppliers_name ON suppliers(name COLLATE NOCASE);

CREATE TABLE customers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT,
  state_code TEXT, gstin TEXT,
  customer_type TEXT NOT NULL DEFAULT 'retail' CHECK (customer_type IN ('retail','wholesale')),
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  notes TEXT, is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)), ${TS}
);
CREATE INDEX idx_customers_name ON customers(name COLLATE NOCASE);
CREATE INDEX idx_customers_phone ON customers(phone);

CREATE TABLE products (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, sku TEXT UNIQUE,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  base_unit TEXT NOT NULL DEFAULT 'piece',
  purchase_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (purchase_price_paise >= 0),
  retail_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (retail_price_paise >= 0),
  wholesale_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (wholesale_price_paise >= 0),
  gst_rate_bp INTEGER NOT NULL DEFAULT 0 CHECK (gst_rate_bp BETWEEN 0 AND 10000),
  hsn_code TEXT,
  stock_qty REAL NOT NULL DEFAULT 0,   -- cached running total; only changed by stock_movements trigger
  min_stock REAL NOT NULL DEFAULT 0,
  notes TEXT, is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)), ${TS}
);
CREATE INDEX idx_products_name ON products(name COLLATE NOCASE);
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_products_supplier ON products(supplier_id);

-- Per-product unit conversion: 1 <unit_name> = factor_to_base x base_unit (e.g. 1 box = 1000 piece)
CREATE TABLE product_units (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  unit_name TEXT NOT NULL,
  factor_to_base REAL NOT NULL CHECK (factor_to_base > 0),
  retail_price_paise INTEGER CHECK (retail_price_paise IS NULL OR retail_price_paise >= 0),
  wholesale_price_paise INTEGER CHECK (wholesale_price_paise IS NULL OR wholesale_price_paise >= 0),
  is_default_sale INTEGER NOT NULL DEFAULT 0 CHECK (is_default_sale IN (0,1)),
  UNIQUE (product_id, unit_name)
);

CREATE TABLE invoice_sequences (
  prefix TEXT NOT NULL, fiscal_year TEXT NOT NULL, last_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (prefix, fiscal_year)
);

-- Invoices keep snapshots of seller/customer so later edits never change history.
CREATE TABLE invoices (
  id INTEGER PRIMARY KEY,
  invoice_no TEXT NOT NULL UNIQUE,
  fiscal_year TEXT NOT NULL, seq INTEGER NOT NULL,
  invoice_date TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL, customer_phone TEXT, customer_address TEXT,
  customer_gstin TEXT, customer_state_code TEXT,
  seller_snapshot TEXT NOT NULL DEFAULT '{}',          -- JSON of company settings at billing time
  tax_mode TEXT NOT NULL DEFAULT 'none' CHECK (tax_mode IN ('none','cgst_sgst','igst')),
  subtotal_paise INTEGER NOT NULL DEFAULT 0, discount_paise INTEGER NOT NULL DEFAULT 0,
  taxable_paise INTEGER NOT NULL DEFAULT 0,
  cgst_paise INTEGER NOT NULL DEFAULT 0, sgst_paise INTEGER NOT NULL DEFAULT 0, igst_paise INTEGER NOT NULL DEFAULT 0,
  round_off_paise INTEGER NOT NULL DEFAULT 0, grand_total_paise INTEGER NOT NULL DEFAULT 0,
  amount_paid_paise INTEGER NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','partial','paid')),
  status TEXT NOT NULL DEFAULT 'final' CHECK (status IN ('final','cancelled')),
  notes TEXT, pdf_path TEXT, print_count INTEGER NOT NULL DEFAULT 0, ${TS},
  UNIQUE (fiscal_year, seq)
);
CREATE INDEX idx_invoices_date ON invoices(invoice_date);
CREATE INDEX idx_invoices_customer ON invoices(customer_id);
CREATE INDEX idx_invoices_status ON invoices(payment_status, status);

CREATE TABLE invoice_items (
  id INTEGER PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL, sku TEXT, hsn_code TEXT,        -- snapshots
  unit_name TEXT NOT NULL, quantity REAL NOT NULL CHECK (quantity > 0),
  factor_to_base REAL NOT NULL DEFAULT 1 CHECK (factor_to_base > 0),
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  cost_price_paise INTEGER NOT NULL DEFAULT 0,                -- per BASE unit at sale time, for profit
  discount_paise INTEGER NOT NULL DEFAULT 0, taxable_paise INTEGER NOT NULL DEFAULT 0,
  gst_rate_bp INTEGER NOT NULL DEFAULT 0,
  cgst_paise INTEGER NOT NULL DEFAULT 0, sgst_paise INTEGER NOT NULL DEFAULT 0, igst_paise INTEGER NOT NULL DEFAULT 0,
  line_total_paise INTEGER NOT NULL DEFAULT 0,
  UNIQUE (invoice_id, line_no)
);
CREATE INDEX idx_invoice_items_invoice ON invoice_items(invoice_id);
CREATE INDEX idx_invoice_items_product ON invoice_items(product_id);

CREATE TABLE purchases (
  id INTEGER PRIMARY KEY,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL, supplier_bill_no TEXT, purchase_date TEXT NOT NULL,
  subtotal_paise INTEGER NOT NULL DEFAULT 0, tax_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL DEFAULT 0, amount_paid_paise INTEGER NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','partial','paid')),
  status TEXT NOT NULL DEFAULT 'final' CHECK (status IN ('final','cancelled')),
  notes TEXT, ${TS}
);
CREATE INDEX idx_purchases_date ON purchases(purchase_date);
CREATE INDEX idx_purchases_supplier ON purchases(supplier_id);

CREATE TABLE purchase_items (
  id INTEGER PRIMARY KEY,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL, unit_name TEXT NOT NULL,
  quantity REAL NOT NULL CHECK (quantity > 0), factor_to_base REAL NOT NULL DEFAULT 1 CHECK (factor_to_base > 0),
  unit_cost_paise INTEGER NOT NULL CHECK (unit_cost_paise >= 0),
  gst_rate_bp INTEGER NOT NULL DEFAULT 0, tax_paise INTEGER NOT NULL DEFAULT 0,
  line_total_paise INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_purchase_items_purchase ON purchase_items(purchase_id);
CREATE INDEX idx_purchase_items_product ON purchase_items(product_id);

-- Append-only stock ledger. products.stock_qty is derived from it by trigger.
CREATE TABLE stock_movements (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK (movement_type IN
    ('opening','purchase','sale','sale_return','purchase_return','adjustment')),
  qty_change_base REAL NOT NULL CHECK (qty_change_base <> 0),   -- + in, - out, in base units
  unit_cost_paise INTEGER,
  reference_type TEXT CHECK (reference_type IN ('invoice','purchase') OR reference_type IS NULL),
  reference_id INTEGER, reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (movement_type <> 'adjustment' OR length(trim(coalesce(reason,''))) > 0)  -- adjustments need a reason
);
CREATE INDEX idx_stock_movements_product ON stock_movements(product_id, created_at);
CREATE INDEX idx_stock_movements_ref ON stock_movements(reference_type, reference_id);

CREATE TRIGGER trg_stock_movement_apply AFTER INSERT ON stock_movements
BEGIN
  UPDATE products SET stock_qty = stock_qty + NEW.qty_change_base,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.product_id;
END;
CREATE TRIGGER trg_stock_movement_no_update BEFORE UPDATE ON stock_movements
BEGIN SELECT RAISE(ABORT, 'stock_movements is append-only'); END;
CREATE TRIGGER trg_stock_movement_no_delete BEFORE DELETE ON stock_movements
BEGIN SELECT RAISE(ABORT, 'stock_movements is append-only'); END;

CREATE TABLE payments (
  id INTEGER PRIMARY KEY,
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),            -- in = from customer, out = to supplier
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL,
  method TEXT NOT NULL CHECK (method IN ('cash','upi','bank','cheque','other')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  payment_date TEXT NOT NULL, reference TEXT, notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_payments_date ON payments(payment_date);
CREATE INDEX idx_payments_invoice ON payments(invoice_id);
CREATE INDEX idx_payments_customer ON payments(customer_id);
CREATE INDEX idx_payments_supplier ON payments(supplier_id);

CREATE TABLE expenses (
  id INTEGER PRIMARY KEY, expense_date TEXT NOT NULL, category TEXT NOT NULL, description TEXT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  method TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash','upi','bank','cheque','other')), ${TS}
);
CREATE INDEX idx_expenses_date ON expenses(expense_date);
`
  }
]

export const LATEST_SCHEMA_VERSION = migrations[migrations.length - 1].version
