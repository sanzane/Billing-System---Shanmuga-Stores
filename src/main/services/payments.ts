import { getDb, localDateString } from '../db/database'
import type { PaymentCreateInput, PaymentFilter, PaymentRecord } from '@shared/ipc'

function statusFor(paid: number, total: number): 'unpaid' | 'partial' | 'paid' {
  if (paid <= 0) return 'unpaid'
  if (paid >= total) return 'paid'
  return 'partial'
}

export function listPayments(filter: PaymentFilter = {}): PaymentRecord[] {
  const where: string[] = []
  const params: unknown[] = []
  if (filter.direction && filter.direction !== 'all') { where.push('p.direction = ?'); params.push(filter.direction) }
  if (filter.method && filter.method !== 'all') { where.push('p.method = ?'); params.push(filter.method) }
  if (filter.fromDate) { where.push('p.payment_date >= ?'); params.push(filter.fromDate) }
  if (filter.toDate) { where.push('p.payment_date <= ?'); params.push(filter.toDate) }

  return getDb().prepare(`
    SELECT p.id, p.direction, p.customer_id customerId, c.name customerName, p.supplier_id supplierId,
           s.name supplierName, p.invoice_id invoiceId, i.invoice_no invoiceNo, p.purchase_id purchaseId,
           p.method, p.amount_paise amountPaise, p.payment_date paymentDate, p.reference, p.notes,
           p.created_at createdAt
      FROM payments p
      LEFT JOIN customers c ON c.id = p.customer_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      LEFT JOIN invoices i ON i.id = p.invoice_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY p.payment_date DESC, p.id DESC LIMIT 500`).all(...params) as PaymentRecord[]
}

export function createPayment(input: PaymentCreateInput): PaymentRecord {
  const amount = Math.round(input.amountPaise)
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Payment amount must be greater than zero')
  const paymentDate = input.paymentDate || localDateString()
  const db = getDb()

  const tx = db.transaction(() => {
    let customerId = input.customerId || null
    let supplierId = input.supplierId || null

    if (input.direction === 'in' && input.invoiceId) {
      const inv = db.prepare('SELECT id, customer_id, grand_total_paise, amount_paid_paise, status FROM invoices WHERE id = ?').get(input.invoiceId) as
        { id: number; customer_id: number | null; grand_total_paise: number; amount_paid_paise: number; status: string } | undefined
      if (!inv) throw new Error('Invoice not found')
      if (inv.status === 'cancelled') throw new Error('Cannot record payment for a cancelled invoice')
      if (!customerId) customerId = inv.customer_id
      const newPaid = inv.amount_paid_paise + amount
      db.prepare(`
        UPDATE invoices SET amount_paid_paise = ?, payment_status = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(
        newPaid, statusFor(newPaid, inv.grand_total_paise), inv.id
      )
    }

    if (input.direction === 'out' && input.purchaseId) {
      const pur = db.prepare('SELECT id, supplier_id, total_paise, amount_paid_paise, status FROM purchases WHERE id = ?').get(input.purchaseId) as
        { id: number; supplier_id: number | null; total_paise: number; amount_paid_paise: number; status: string } | undefined
      if (!pur) throw new Error('Purchase not found')
      if (pur.status === 'cancelled') throw new Error('Cannot record payment for a cancelled purchase')
      if (!supplierId) supplierId = pur.supplier_id
      const newPaid = pur.amount_paid_paise + amount
      db.prepare(`
        UPDATE purchases SET amount_paid_paise = ?, payment_status = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(
        newPaid, statusFor(newPaid, pur.total_paise), pur.id
      )
    }

    const res = db.prepare(`
      INSERT INTO payments (direction, customer_id, supplier_id, invoice_id, purchase_id, method, amount_paise, payment_date, reference, notes)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
      input.direction, customerId, supplierId, input.invoiceId || null, input.purchaseId || null,
      input.method || 'cash', amount, paymentDate, input.reference?.trim() || null, input.notes?.trim() || null
    )
    return Number(res.lastInsertRowid)
  })

  const id = tx()
  return db.prepare(`
    SELECT p.id, p.direction, p.customer_id customerId, c.name customerName, p.supplier_id supplierId,
           s.name supplierName, p.invoice_id invoiceId, i.invoice_no invoiceNo, p.purchase_id purchaseId,
           p.method, p.amount_paise amountPaise, p.payment_date paymentDate, p.reference, p.notes,
           p.created_at createdAt
      FROM payments p
      LEFT JOIN customers c ON c.id = p.customer_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      LEFT JOIN invoices i ON i.id = p.invoice_id
     WHERE p.id = ?`).get(id) as PaymentRecord
}
