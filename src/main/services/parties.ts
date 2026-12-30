import { getDb } from '../db/database'
import type { Customer, CustomerInput, StatementEntry, Supplier, SupplierInput } from '@shared/ipc'

interface CustomerRow {
  id: number; name: string; phone: string | null; email: string | null; address: string | null
  state_code: string | null; gstin: string | null; customer_type: 'retail' | 'wholesale'
  opening_balance_paise: number; notes: string | null; is_active: number; outstanding_paise: number
}

interface SupplierRow {
  id: number; name: string; phone: string | null; email: string | null; address: string | null
  state_code: string | null; gstin: string | null
  opening_balance_paise: number; notes: string | null; is_active: number; payable_paise: number
}

function mapCustomer(r: CustomerRow): Customer {
  return {
    id: r.id, name: r.name, phone: r.phone, email: r.email, address: r.address,
    stateCode: r.state_code, gstin: r.gstin, customerType: r.customer_type,
    openingBalancePaise: r.opening_balance_paise, outstandingPaise: r.outstanding_paise,
    notes: r.notes, isActive: r.is_active === 1
  }
}

function mapSupplier(r: SupplierRow): Supplier {
  return {
    id: r.id, name: r.name, phone: r.phone, email: r.email, address: r.address,
    stateCode: r.state_code, gstin: r.gstin,
    openingBalancePaise: r.opening_balance_paise, payablePaise: r.payable_paise,
    notes: r.notes, isActive: r.is_active === 1
  }
}

const CUSTOMER_SELECT = `
  SELECT c.*,
    c.opening_balance_paise
    + COALESCE((SELECT SUM(grand_total_paise) FROM invoices i WHERE i.customer_id = c.id AND i.status = 'final'), 0)
    - COALESCE((SELECT SUM(amount_paise) FROM payments p WHERE p.customer_id = c.id AND p.direction = 'in'), 0)
    AS outstanding_paise
  FROM customers c`

const SUPPLIER_SELECT = `
  SELECT s.*,
    s.opening_balance_paise
    + COALESCE((SELECT SUM(total_paise) FROM purchases pu WHERE pu.supplier_id = s.id AND pu.status = 'final'), 0)
    - COALESCE((SELECT SUM(amount_paise) FROM payments p WHERE p.supplier_id = s.id AND p.direction = 'out'), 0)
    AS payable_paise
  FROM suppliers s`

export function listCustomers(search = '', includeInactive = false): Customer[] {
  const like = `%${search.trim()}%`
  const where: string[] = []
  const params: unknown[] = []
  if (!includeInactive) where.push('c.is_active = 1')
  if (search.trim()) {
    where.push('(c.name LIKE ? OR COALESCE(c.phone, \'\') LIKE ? OR COALESCE(c.gstin, \'\') LIKE ?)')
    params.push(like, like, like)
  }
  const rows = getDb().prepare(
    `${CUSTOMER_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.is_active DESC, c.name COLLATE NOCASE`
  ).all(...params) as CustomerRow[]
  return rows.map(mapCustomer)
}

export function saveCustomer(input: CustomerInput): Customer {
  const name = input.name.trim()
  if (!name) throw new Error('Customer name is required')
  const db = getDb()
  const opening = Math.round(input.openingBalancePaise || 0)
  const isActive = input.isActive === false ? 0 : 1
  let id: number
  if (input.id) {
    db.prepare(`
      UPDATE customers SET name=?, phone=?, email=?, address=?, state_code=?, gstin=?,
        customer_type=?, opening_balance_paise=?, notes=?, is_active=?,
        updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(
      name, input.phone?.trim() || null, input.email?.trim() || null, input.address?.trim() || null,
      input.stateCode?.trim() || null, input.gstin?.trim() || null,
      input.customerType === 'wholesale' ? 'wholesale' : 'retail',
      opening, input.notes?.trim() || null, isActive, input.id
    )
    id = input.id
  } else {
    const res = db.prepare(`
      INSERT INTO customers (name, phone, email, address, state_code, gstin, customer_type, opening_balance_paise, notes, is_active)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
      name, input.phone?.trim() || null, input.email?.trim() || null, input.address?.trim() || null,
      input.stateCode?.trim() || null, input.gstin?.trim() || null,
      input.customerType === 'wholesale' ? 'wholesale' : 'retail',
      opening, input.notes?.trim() || null, isActive
    )
    id = Number(res.lastInsertRowid)
  }
  const row = db.prepare(`${CUSTOMER_SELECT} WHERE c.id = ?`).get(id) as CustomerRow
  return mapCustomer(row)
}

export function getCustomerStatement(customerId: number): StatementEntry[] {
  const db = getDb()
  const c = db.prepare('SELECT opening_balance_paise FROM customers WHERE id = ?').get(customerId) as { opening_balance_paise: number } | undefined
  if (!c) throw new Error('Customer not found')
  const raw = db.prepare(`
    SELECT invoice_date date, 'Invoice' kind, invoice_no reference, grand_total_paise debit, 0 credit, created_at at
      FROM invoices WHERE customer_id = ? AND status = 'final'
    UNION ALL
    SELECT payment_date date, 'Payment (' || method || ')' kind, COALESCE(reference, '-') reference, 0 debit, amount_paise credit, created_at at
      FROM payments WHERE customer_id = ? AND direction = 'in'
    ORDER BY date ASC, at ASC`).all(customerId, customerId) as { date: string; kind: string; reference: string; debit: number; credit: number }[]

  let bal = c.opening_balance_paise
  const out: StatementEntry[] = []
  if (bal !== 0) {
    out.push({ date: '', kind: 'Opening balance', reference: '-', debitPaise: bal > 0 ? bal : 0, creditPaise: bal < 0 ? -bal : 0, balancePaise: bal })
  }
  for (const r of raw) {
    bal += r.debit - r.credit
    out.push({ date: r.date, kind: r.kind, reference: r.reference, debitPaise: r.debit, creditPaise: r.credit, balancePaise: bal })
  }
  return out
}

export function listSuppliers(search = '', includeInactive = false): Supplier[] {
  const like = `%${search.trim()}%`
  const where: string[] = []
  const params: unknown[] = []
  if (!includeInactive) where.push('s.is_active = 1')
  if (search.trim()) {
    where.push('(s.name LIKE ? OR COALESCE(s.phone, \'\') LIKE ? OR COALESCE(s.gstin, \'\') LIKE ?)')
    params.push(like, like, like)
  }
  const rows = getDb().prepare(
    `${SUPPLIER_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.is_active DESC, s.name COLLATE NOCASE`
  ).all(...params) as SupplierRow[]
  return rows.map(mapSupplier)
}

export function saveSupplier(input: SupplierInput): Supplier {
  const name = input.name.trim()
  if (!name) throw new Error('Supplier name is required')
  const db = getDb()
  const opening = Math.round(input.openingBalancePaise || 0)
  const isActive = input.isActive === false ? 0 : 1
  let id: number
  if (input.id) {
    db.prepare(`
      UPDATE suppliers SET name=?, phone=?, email=?, address=?, state_code=?, gstin=?,
        opening_balance_paise=?, notes=?, is_active=?,
        updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(
      name, input.phone?.trim() || null, input.email?.trim() || null, input.address?.trim() || null,
      input.stateCode?.trim() || null, input.gstin?.trim() || null,
      opening, input.notes?.trim() || null, isActive, input.id
    )
    id = input.id
  } else {
    const res = db.prepare(`
      INSERT INTO suppliers (name, phone, email, address, state_code, gstin, opening_balance_paise, notes, is_active)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(
      name, input.phone?.trim() || null, input.email?.trim() || null, input.address?.trim() || null,
      input.stateCode?.trim() || null, input.gstin?.trim() || null,
      opening, input.notes?.trim() || null, isActive
    )
    id = Number(res.lastInsertRowid)
  }
  const row = db.prepare(`${SUPPLIER_SELECT} WHERE s.id = ?`).get(id) as SupplierRow
  return mapSupplier(row)
}

export function getSupplierStatement(supplierId: number): StatementEntry[] {
  const db = getDb()
  const s = db.prepare('SELECT opening_balance_paise FROM suppliers WHERE id = ?').get(supplierId) as { opening_balance_paise: number } | undefined
  if (!s) throw new Error('Supplier not found')
  const raw = db.prepare(`
    SELECT purchase_date date, 'Purchase' kind, COALESCE(supplier_bill_no, 'Bill #' || id) reference, total_paise debit, 0 credit, created_at at
      FROM purchases WHERE supplier_id = ? AND status = 'final'
    UNION ALL
    SELECT payment_date date, 'Payment (' || method || ')' kind, COALESCE(reference, '-') reference, 0 debit, amount_paise credit, created_at at
      FROM payments WHERE supplier_id = ? AND direction = 'out'
    ORDER BY date ASC, at ASC`).all(supplierId, supplierId) as { date: string; kind: string; reference: string; debit: number; credit: number }[]

  let bal = s.opening_balance_paise
  const out: StatementEntry[] = []
  if (bal !== 0) {
    out.push({ date: '', kind: 'Opening balance', reference: '-', debitPaise: bal > 0 ? bal : 0, creditPaise: bal < 0 ? -bal : 0, balancePaise: bal })
  }
  for (const r of raw) {
    bal += r.debit - r.credit
    out.push({ date: r.date, kind: r.kind, reference: r.reference, debitPaise: r.debit, creditPaise: r.credit, balancePaise: bal })
  }
  return out
}
