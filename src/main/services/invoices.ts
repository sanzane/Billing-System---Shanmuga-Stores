import { getDb, localDateString } from '../db/database'
import { getSettings } from './settings'
import { splitGst } from '../../shared/money'
import type { InvoiceCreateInput, InvoiceDetail, InvoiceFilter, InvoiceItemDetail, InvoiceSummary, PaymentRecord, TaxMode } from '@shared/ipc'

function fiscalYearFor(dateStr: string): string {
  const [yStr, mStr] = dateStr.split('-')
  const y = Number(yStr) || new Date().getFullYear()
  const m = Number(mStr) || 1
  const start = m >= 4 ? y : y - 1
  const end = (start + 1) % 100
  return `${start}-${String(end).padStart(2, '0')}`
}

function nextInvoiceNumber(prefix: string, fy: string): { invoiceNo: string; seq: number } {
  const db = getDb()
  db.prepare(`
    INSERT INTO invoice_sequences (prefix, fiscal_year, last_seq) VALUES (?, ?, 0)
    ON CONFLICT(prefix, fiscal_year) DO NOTHING`).run(prefix, fy)
  db.prepare(`UPDATE invoice_sequences SET last_seq = last_seq + 1 WHERE prefix = ? AND fiscal_year = ?`).run(prefix, fy)
  const row = db.prepare(`SELECT last_seq FROM invoice_sequences WHERE prefix = ? AND fiscal_year = ?`).get(prefix, fy) as { last_seq: number }
  return { invoiceNo: `${prefix}-${fy}-${String(row.last_seq).padStart(4, '0')}`, seq: row.last_seq }
}

function paymentStatusFor(paid: number, total: number): 'unpaid' | 'partial' | 'paid' {
  if (paid <= 0) return 'unpaid'
  if (paid >= total) return 'paid'
  return 'partial'
}

export function listInvoices(filter: InvoiceFilter = {}): InvoiceSummary[] {
  const where: string[] = []
  const params: unknown[] = []
  if (filter.search?.trim()) {
    const like = `%${filter.search.trim()}%`
    where.push('(invoice_no LIKE ? OR customer_name LIKE ? OR COALESCE(customer_phone, \'\') LIKE ?)')
    params.push(like, like, like)
  }
  if (filter.fromDate) { where.push('invoice_date >= ?'); params.push(filter.fromDate) }
  if (filter.toDate) { where.push('invoice_date <= ?'); params.push(filter.toDate) }
  if (filter.status && filter.status !== 'all') { where.push('status = ?'); params.push(filter.status) }
  if (filter.paymentStatus && filter.paymentStatus !== 'all') { where.push('payment_status = ?'); params.push(filter.paymentStatus) }

  return getDb().prepare(`
    SELECT id, invoice_no invoiceNo, invoice_date invoiceDate, customer_id customerId,
           customer_name customerName, customer_phone customerPhone, tax_mode taxMode,
           grand_total_paise grandTotalPaise, amount_paid_paise amountPaidPaise,
           payment_status paymentStatus, status, print_count printCount, created_at createdAt
      FROM invoices
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY id DESC LIMIT 500`).all(...params) as InvoiceSummary[]
}

export function getInvoiceDetail(id: number): InvoiceDetail {
  const db = getDb()
  const inv = db.prepare(`
    SELECT id, invoice_no invoiceNo, fiscal_year fiscalYear, seq, invoice_date invoiceDate,
           customer_id customerId, customer_name customerName, customer_phone customerPhone,
           customer_address customerAddress, customer_gstin customerGstin, customer_state_code customerStateCode,
           tax_mode taxMode, subtotal_paise subtotalPaise, discount_paise discountPaise, taxable_paise taxablePaise,
           cgst_paise cgstPaise, sgst_paise sgstPaise, igst_paise igstPaise, round_off_paise roundOffPaise,
           grand_total_paise grandTotalPaise, amount_paid_paise amountPaidPaise, payment_status paymentStatus,
           status, notes, pdf_path pdfPath, print_count printCount, created_at createdAt
      FROM invoices WHERE id = ?`).get(id) as Omit<InvoiceDetail, 'items' | 'payments'> | undefined
  if (!inv) throw new Error('Invoice not found')

  const items = db.prepare(`
    SELECT id, line_no lineNo, product_id productId, product_name productName, sku, hsn_code hsnCode,
           unit_name unitName, quantity, factor_to_base factorToBase, unit_price_paise unitPricePaise,
           cost_price_paise costPricePaise, discount_paise discountPaise, taxable_paise taxablePaise,
           gst_rate_bp gstRateBp, cgst_paise cgstPaise, sgst_paise sgstPaise, igst_paise igstPaise,
           line_total_paise lineTotalPaise
      FROM invoice_items WHERE invoice_id = ? ORDER BY line_no ASC`).all(id) as InvoiceItemDetail[]

  const payments = db.prepare(`
    SELECT p.id, p.direction, p.customer_id customerId, c.name customerName, p.supplier_id supplierId,
           s.name supplierName, p.invoice_id invoiceId, i.invoice_no invoiceNo, p.purchase_id purchaseId,
           p.method, p.amount_paise amountPaise, p.payment_date paymentDate, p.reference, p.notes,
           p.created_at createdAt
      FROM payments p
      LEFT JOIN customers c ON c.id = p.customer_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      LEFT JOIN invoices i ON i.id = p.invoice_id
     WHERE p.invoice_id = ? ORDER BY p.id ASC`).all(id) as PaymentRecord[]

  return { ...inv, items, payments }
}

export function createInvoice(input: InvoiceCreateInput): InvoiceDetail {
  const customerName = input.customerName.trim() || 'Walk-in Customer'
  if (!input.items || input.items.length === 0) throw new Error('Add at least one item to the bill')
  const invoiceDate = input.invoiceDate || localDateString()
  const settings = getSettings()
  const prefix = (settings.invoice_prefix || 'SSS').trim() || 'SSS'
  const fy = fiscalYearFor(invoiceDate)
  const taxMode: TaxMode = settings.gst_enabled === '0' ? 'none' : input.taxMode

  const db = getDb()
  const tx = db.transaction(() => {
    const { invoiceNo, seq } = nextInvoiceNumber(prefix, fy)
    const billDiscount = Math.max(0, Math.round(input.discountPaise || 0))

    let subtotal = 0
    let lineDiscounts = 0
    const prepared = input.items.map((raw, idx) => {
      const qty = Number(raw.quantity)
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(`Invalid quantity on line ${idx + 1}`)
      const factor = Number(raw.factorToBase) || 1
      if (!Number.isFinite(factor) || factor <= 0) throw new Error(`Invalid unit factor on line ${idx + 1}`)
      const unitPrice = Math.max(0, Math.round(raw.unitPricePaise))
      const lineGross = Math.round(qty * unitPrice)
      const disc = Math.min(lineGross, Math.max(0, Math.round(raw.discountPaise || 0)))
      subtotal += lineGross
      lineDiscounts += disc

      let costPricePaise = 0
      let sku = raw.sku?.trim() || null
      let hsnCode = raw.hsnCode?.trim() || null
      let productName = raw.productName.trim()
      if (raw.productId) {
        const p = db.prepare('SELECT name, sku, hsn_code, purchase_price_paise FROM products WHERE id = ?').get(raw.productId) as
          { name: string; sku: string | null; hsn_code: string | null; purchase_price_paise: number } | undefined
        if (p) {
          costPricePaise = p.purchase_price_paise
          if (!productName) productName = p.name
          if (!sku) sku = p.sku
          if (!hsnCode) hsnCode = p.hsn_code
        }
      }
      if (!productName) throw new Error(`Item name is required on line ${idx + 1}`)

      return {
        lineNo: idx + 1,
        productId: raw.productId || null,
        productName, sku, hsnCode,
        unitName: raw.unitName || 'piece',
        quantity: qty, factorToBase: factor,
        unitPricePaise: unitPrice, costPricePaise,
        lineGross, lineDiscount: disc,
        gstRateBp: taxMode === 'none' ? 0 : Math.max(0, Math.min(10000, Math.round(raw.gstRateBp || 0)))
      }
    })

    const totalDiscount = Math.min(subtotal, lineDiscounts + billDiscount)
    // Distribute bill-level discount proportionally across lines so GST is calculated on net taxable value
    const afterLineDisc = subtotal - lineDiscounts
    let billDiscRemaining = Math.min(billDiscount, afterLineDisc)

    let totalTaxable = 0
    let totalCgst = 0
    let totalSgst = 0
    let totalIgst = 0

    const finalLines = prepared.map((l, idx) => {
      const netBeforeBill = l.lineGross - l.lineDiscount
      let share = 0
      if (billDiscRemaining > 0 && afterLineDisc > 0) {
        share = idx === prepared.length - 1
          ? billDiscRemaining
          : Math.min(billDiscRemaining, Math.round((netBeforeBill / afterLineDisc) * Math.min(billDiscount, afterLineDisc)))
        billDiscRemaining -= share
      }
      const discountPaise = l.lineDiscount + share
      const taxablePaise = Math.max(0, l.lineGross - discountPaise)
      const { cgst, sgst, igst } = splitGst(taxablePaise, l.gstRateBp, taxMode)
      const lineTotalPaise = taxablePaise + cgst + sgst + igst
      totalTaxable += taxablePaise
      totalCgst += cgst
      totalSgst += sgst
      totalIgst += igst
      return { ...l, discountPaise, taxablePaise, cgstPaise: cgst, sgstPaise: sgst, igstPaise: igst, lineTotalPaise }
    })

    const exactTotal = totalTaxable + totalCgst + totalSgst + totalIgst
    const grandTotal = Math.round(exactTotal / 100) * 100
    const roundOff = grandTotal - exactTotal

    const paid = Math.min(grandTotal, Math.max(0, Math.round(input.paymentAmountPaise || 0)))
    const paymentStatus = paymentStatusFor(paid, grandTotal)

    const sellerSnapshot = JSON.stringify({
      company_name: settings.company_name || 'Sri Shanmuga Stores',
      brand_name: settings.brand_name || 'GPSCo',
      company_address: settings.company_address || '',
      company_phone: settings.company_phone || '',
      company_email: settings.company_email || '',
      company_gstin: settings.company_gstin || '',
      company_state_code: settings.company_state_code || ''
    })

    const invRes = db.prepare(`
      INSERT INTO invoices (
        invoice_no, fiscal_year, seq, invoice_date, customer_id,
        customer_name, customer_phone, customer_address, customer_gstin, customer_state_code,
        seller_snapshot, tax_mode, subtotal_paise, discount_paise, taxable_paise,
        cgst_paise, sgst_paise, igst_paise, round_off_paise, grand_total_paise,
        amount_paid_paise, payment_status, status, notes
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'final',?)`).run(
      invoiceNo, fy, seq, invoiceDate, input.customerId || null,
      customerName, input.customerPhone?.trim() || null, input.customerAddress?.trim() || null,
      input.customerGstin?.trim() || null, input.customerStateCode?.trim() || null,
      sellerSnapshot, taxMode, subtotal, totalDiscount, totalTaxable,
      totalCgst, totalSgst, totalIgst, roundOff, grandTotal,
      paid, paymentStatus, input.notes?.trim() || null
    )
    const invoiceId = Number(invRes.lastInsertRowid)

    const insertItem = db.prepare(`
      INSERT INTO invoice_items (
        invoice_id, line_no, product_id, product_name, sku, hsn_code,
        unit_name, quantity, factor_to_base, unit_price_paise, cost_price_paise,
        discount_paise, taxable_paise, gst_rate_bp, cgst_paise, sgst_paise, igst_paise, line_total_paise
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    const insertMove = db.prepare(`
      INSERT INTO stock_movements (product_id, movement_type, qty_change_base, unit_cost_paise, reference_type, reference_id, reason)
      VALUES (?, 'sale', ?, ?, 'invoice', ?, ?)`)

    for (const l of finalLines) {
      insertItem.run(
        invoiceId, l.lineNo, l.productId, l.productName, l.sku, l.hsnCode,
        l.unitName, l.quantity, l.factorToBase, l.unitPricePaise, l.costPricePaise,
        l.discountPaise, l.taxablePaise, l.gstRateBp, l.cgstPaise, l.sgstPaise, l.igstPaise, l.lineTotalPaise
      )
      if (l.productId) {
        insertMove.run(l.productId, -(l.quantity * l.factorToBase), l.costPricePaise, invoiceId, `Sold on ${invoiceNo}`)
      }
    }

    if (paid > 0) {
      db.prepare(`
        INSERT INTO payments (direction, customer_id, invoice_id, method, amount_paise, payment_date, reference, notes)
        VALUES ('in', ?, ?, ?, ?, ?, ?, ?)`).run(
        input.customerId || null, invoiceId, input.paymentMethod || 'cash',
        paid, invoiceDate, input.paymentReference?.trim() || null, `Payment for ${invoiceNo}`
      )
    }

    return invoiceId
  })

  const id = tx()
  return getInvoiceDetail(id)
}

export function cancelInvoice(id: number, reason: string): InvoiceDetail {
  const cleanReason = reason.trim()
  if (!cleanReason) throw new Error('A cancellation reason is required')
  const db = getDb()
  const tx = db.transaction(() => {
    const inv = db.prepare('SELECT id, invoice_no, status, notes FROM invoices WHERE id = ?').get(id) as
      { id: number; invoice_no: string; status: string; notes: string | null } | undefined
    if (!inv) throw new Error('Invoice not found')
    if (inv.status === 'cancelled') throw new Error('Invoice is already cancelled')

    const noteLine = `[Cancelled: ${cleanReason}]`
    const newNotes = inv.notes ? `${inv.notes}\n${noteLine}` : noteLine
    db.prepare(`
      UPDATE invoices SET status = 'cancelled', notes = ?,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(newNotes, id)

    const items = db.prepare('SELECT product_id, quantity, factor_to_base, cost_price_paise FROM invoice_items WHERE invoice_id = ?').all(id) as
      { product_id: number | null; quantity: number; factor_to_base: number; cost_price_paise: number }[]
    const insertMove = db.prepare(`
      INSERT INTO stock_movements (product_id, movement_type, qty_change_base, unit_cost_paise, reference_type, reference_id, reason)
      VALUES (?, 'sale_return', ?, ?, 'invoice', ?, ?)`)
    for (const it of items) {
      if (it.product_id) {
        insertMove.run(it.product_id, it.quantity * it.factor_to_base, it.cost_price_paise, id, `Cancelled ${inv.invoice_no}: ${cleanReason}`)
      }
    }
  })
  tx()
  return getInvoiceDetail(id)
}
