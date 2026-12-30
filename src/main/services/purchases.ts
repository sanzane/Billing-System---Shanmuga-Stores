import { getDb, localDateString } from '../db/database'
import { taxFor } from '../../shared/money'
import type { PaymentRecord, PurchaseCreateInput, PurchaseDetail, PurchaseItemDetail, PurchaseSummary } from '@shared/ipc'

function paymentStatusFor(paid: number, total: number): 'unpaid' | 'partial' | 'paid' {
  if (paid <= 0) return 'unpaid'
  if (paid >= total) return 'paid'
  return 'partial'
}

export function listPurchases(search = ''): PurchaseSummary[] {
  const where: string[] = []
  const params: unknown[] = []
  if (search.trim()) {
    const like = `%${search.trim()}%`
    where.push('(supplier_name LIKE ? OR COALESCE(supplier_bill_no, \'\') LIKE ?)')
    params.push(like, like)
  }
  return getDb().prepare(`
    SELECT id, supplier_id supplierId, supplier_name supplierName, supplier_bill_no supplierBillNo,
           purchase_date purchaseDate, subtotal_paise subtotalPaise, tax_paise taxPaise,
           total_paise totalPaise, amount_paid_paise amountPaidPaise, payment_status paymentStatus,
           status, notes, created_at createdAt
      FROM purchases
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY id DESC LIMIT 500`).all(...params) as PurchaseSummary[]
}

export function getPurchaseDetail(id: number): PurchaseDetail {
  const db = getDb()
  const p = db.prepare(`
    SELECT id, supplier_id supplierId, supplier_name supplierName, supplier_bill_no supplierBillNo,
           purchase_date purchaseDate, subtotal_paise subtotalPaise, tax_paise taxPaise,
           total_paise totalPaise, amount_paid_paise amountPaidPaise, payment_status paymentStatus,
           status, notes, created_at createdAt
      FROM purchases WHERE id = ?`).get(id) as Omit<PurchaseDetail, 'items' | 'payments'> | undefined
  if (!p) throw new Error('Purchase not found')

  const items = db.prepare(`
    SELECT id, product_id productId, product_name productName, unit_name unitName,
           quantity, factor_to_base factorToBase, unit_cost_paise unitCostPaise,
           gst_rate_bp gstRateBp, tax_paise taxPaise, line_total_paise lineTotalPaise
      FROM purchase_items WHERE purchase_id = ? ORDER BY id ASC`).all(id) as PurchaseItemDetail[]

  const payments = db.prepare(`
    SELECT py.id, py.direction, py.customer_id customerId, c.name customerName, py.supplier_id supplierId,
           s.name supplierName, py.invoice_id invoiceId, i.invoice_no invoiceNo, py.purchase_id purchaseId,
           py.method, py.amount_paise amountPaise, py.payment_date paymentDate, py.reference, py.notes,
           py.created_at createdAt
      FROM payments py
      LEFT JOIN customers c ON c.id = py.customer_id
      LEFT JOIN suppliers s ON s.id = py.supplier_id
      LEFT JOIN invoices i ON i.id = py.invoice_id
     WHERE py.purchase_id = ? ORDER BY py.id ASC`).all(id) as PaymentRecord[]

  return { ...p, items, payments }
}

export function createPurchase(input: PurchaseCreateInput): PurchaseDetail {
  const supplierName = input.supplierName.trim() || 'General Supplier'
  if (!input.items || input.items.length === 0) throw new Error('Add at least one item to the purchase')
  const purchaseDate = input.purchaseDate || localDateString()

  const db = getDb()
  const tx = db.transaction(() => {
    let subtotal = 0
    let taxTotal = 0
    const lines = input.items.map((raw, idx) => {
      const qty = Number(raw.quantity)
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(`Invalid quantity on line ${idx + 1}`)
      const factor = Number(raw.factorToBase) || 1
      if (!Number.isFinite(factor) || factor <= 0) throw new Error(`Invalid unit factor on line ${idx + 1}`)
      const unitCost = Math.max(0, Math.round(raw.unitCostPaise))
      const lineSub = Math.round(qty * unitCost)
      const gstBp = Math.max(0, Math.min(10000, Math.round(raw.gstRateBp || 0)))
      const tax = taxFor(lineSub, gstBp)
      subtotal += lineSub
      taxTotal += tax
      return {
        productId: raw.productId || null,
        productName: raw.productName.trim() || `Item ${idx + 1}`,
        unitName: raw.unitName || 'piece',
        quantity: qty, factorToBase: factor, unitCostPaise: unitCost,
        gstRateBp: gstBp, taxPaise: tax, lineTotalPaise: lineSub + tax
      }
    })

    const total = subtotal + taxTotal
    const paid = Math.min(total, Math.max(0, Math.round(input.paymentAmountPaise || 0)))
    const status = paymentStatusFor(paid, total)

    const res = db.prepare(`
      INSERT INTO purchases (
        supplier_id, supplier_name, supplier_bill_no, purchase_date,
        subtotal_paise, tax_paise, total_paise, amount_paid_paise, payment_status, status, notes
      ) VALUES (?,?,?,?,?,?,?,?,?,'final',?)`).run(
      input.supplierId || null, supplierName, input.supplierBillNo?.trim() || null, purchaseDate,
      subtotal, taxTotal, total, paid, status, input.notes?.trim() || null
    )
    const purchaseId = Number(res.lastInsertRowid)

    const insertItem = db.prepare(`
      INSERT INTO purchase_items (
        purchase_id, product_id, product_name, unit_name, quantity, factor_to_base,
        unit_cost_paise, gst_rate_bp, tax_paise, line_total_paise
      ) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    const insertMove = db.prepare(`
      INSERT INTO stock_movements (product_id, movement_type, qty_change_base, unit_cost_paise, reference_type, reference_id, reason)
      VALUES (?, 'purchase', ?, ?, 'purchase', ?, ?)`)

    for (const l of lines) {
      insertItem.run(
        purchaseId, l.productId, l.productName, l.unitName, l.quantity, l.factorToBase,
        l.unitCostPaise, l.gstRateBp, l.taxPaise, l.lineTotalPaise
      )
      if (l.productId) {
        const baseCost = Math.round(l.unitCostPaise / l.factorToBase)
        insertMove.run(l.productId, l.quantity * l.factorToBase, baseCost, purchaseId,
          `Purchased${input.supplierBillNo ? ' (bill ' + input.supplierBillNo.trim() + ')' : ''} from ${supplierName}`)
      }
    }

    if (paid > 0) {
      db.prepare(`
        INSERT INTO payments (direction, supplier_id, purchase_id, method, amount_paise, payment_date, reference, notes)
        VALUES ('out', ?, ?, ?, ?, ?, ?, ?)`).run(
        input.supplierId || null, purchaseId, input.paymentMethod || 'cash',
        paid, purchaseDate, input.paymentReference?.trim() || null, `Payment for purchase #${purchaseId}`
      )
    }

    return purchaseId
  })

  return getPurchaseDetail(tx())
}

export function cancelPurchase(id: number, reason: string): PurchaseDetail {
  const cleanReason = reason.trim()
  if (!cleanReason) throw new Error('A cancellation reason is required')
  const db = getDb()
  const tx = db.transaction(() => {
    const p = db.prepare('SELECT id, status, notes FROM purchases WHERE id = ?').get(id) as
      { id: number; status: string; notes: string | null } | undefined
    if (!p) throw new Error('Purchase not found')
    if (p.status === 'cancelled') throw new Error('Purchase is already cancelled')

    const noteLine = `[Cancelled: ${cleanReason}]`
    db.prepare(`
      UPDATE purchases SET status = 'cancelled', notes = ?,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(
      p.notes ? `${p.notes}\n${noteLine}` : noteLine, id
    )

    const items = db.prepare('SELECT product_id, quantity, factor_to_base, unit_cost_paise FROM purchase_items WHERE purchase_id = ?').all(id) as
      { product_id: number | null; quantity: number; factor_to_base: number; unit_cost_paise: number }[]
    const insertMove = db.prepare(`
      INSERT INTO stock_movements (product_id, movement_type, qty_change_base, unit_cost_paise, reference_type, reference_id, reason)
      VALUES (?, 'purchase_return', ?, ?, 'purchase', ?, ?)`)
    for (const it of items) {
      if (it.product_id) {
        insertMove.run(it.product_id, -(it.quantity * it.factor_to_base), Math.round(it.unit_cost_paise / it.factor_to_base),
          id, `Cancelled purchase #${id}: ${cleanReason}`)
      }
    }
  })
  tx()
  return getPurchaseDetail(id)
}
