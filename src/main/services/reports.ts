import { getDb } from '../db/database'
import type { ReportSummary } from '@shared/ipc'

export function getReportSummary(fromDate: string, toDate: string): ReportSummary {
  const db = getDb()
  const one = <T>(sql: string, ...p: unknown[]) => db.prepare(sql).get(...p) as T

  const sales = one<{
    c: number; sub: number; disc: number; tax: number; cgst: number; sgst: number; igst: number; total: number
  }>(`
    SELECT COUNT(*) c,
           COALESCE(SUM(subtotal_paise),0) sub,
           COALESCE(SUM(discount_paise),0) disc,
           COALESCE(SUM(taxable_paise),0) tax,
           COALESCE(SUM(cgst_paise),0) cgst,
           COALESCE(SUM(sgst_paise),0) sgst,
           COALESCE(SUM(igst_paise),0) igst,
           COALESCE(SUM(grand_total_paise),0) total
      FROM invoices WHERE status='final' AND invoice_date BETWEEN ? AND ?`, fromDate, toDate)

  const cogs = one<{ s: number }>(`
    SELECT COALESCE(SUM(ROUND(ii.quantity * ii.factor_to_base * ii.cost_price_paise)),0) s
      FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
     WHERE i.status='final' AND i.invoice_date BETWEEN ? AND ?`, fromDate, toDate)

  const collected = one<{ s: number }>(`
    SELECT COALESCE(SUM(amount_paise),0) s FROM payments
     WHERE direction='in' AND payment_date BETWEEN ? AND ?`, fromDate, toDate)

  const purchases = one<{ s: number }>(`
    SELECT COALESCE(SUM(total_paise),0) s FROM purchases
     WHERE status='final' AND purchase_date BETWEEN ? AND ?`, fromDate, toDate)

  const paidOut = one<{ s: number }>(`
    SELECT COALESCE(SUM(amount_paise),0) s FROM payments
     WHERE direction='out' AND payment_date BETWEEN ? AND ?`, fromDate, toDate)

  const expenses = one<{ s: number }>(`
    SELECT COALESCE(SUM(amount_paise),0) s FROM expenses
     WHERE expense_date BETWEEN ? AND ?`, fromDate, toDate)

  const gstBreakdown = db.prepare(`
    SELECT ii.gst_rate_bp rateBp,
           COALESCE(SUM(ii.taxable_paise),0) taxablePaise,
           COALESCE(SUM(ii.cgst_paise),0) cgstPaise,
           COALESCE(SUM(ii.sgst_paise),0) sgstPaise,
           COALESCE(SUM(ii.igst_paise),0) igstPaise
      FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
     WHERE i.status='final' AND i.invoice_date BETWEEN ? AND ?
     GROUP BY ii.gst_rate_bp ORDER BY ii.gst_rate_bp ASC`).all(fromDate, toDate) as ReportSummary['gstBreakdown']

  const topProducts = db.prepare(`
    SELECT ii.product_name productName,
           COALESCE(SUM(ii.quantity * ii.factor_to_base),0) qtyBase,
           COALESCE(SUM(ii.line_total_paise),0) salesPaise,
           COALESCE(SUM(ii.taxable_paise - ROUND(ii.quantity * ii.factor_to_base * ii.cost_price_paise)),0) profitPaise
      FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
     WHERE i.status='final' AND i.invoice_date BETWEEN ? AND ?
     GROUP BY ii.product_name ORDER BY salesPaise DESC LIMIT 15`).all(fromDate, toDate) as ReportSummary['topProducts']

  const stockAgg = one<{ v: number }>(`
    SELECT COALESCE(SUM(CASE WHEN stock_qty > 0 THEN ROUND(stock_qty * purchase_price_paise) ELSE 0 END),0) v
      FROM products WHERE is_active=1`)

  const lowStock = db.prepare(`
    SELECT id, name, stock_qty stockQty, min_stock minStock, base_unit unit,
           CASE WHEN stock_qty > 0 THEN ROUND(stock_qty * purchase_price_paise) ELSE 0 END valuePaise
      FROM products WHERE is_active=1 AND stock_qty <= min_stock
     ORDER BY (stock_qty - min_stock), name LIMIT 50`).all() as ReportSummary['lowStock']

  const outstandingCustomers = db.prepare(`
    SELECT * FROM (
      SELECT c.id, c.name, c.phone,
             (c.opening_balance_paise
              + COALESCE((SELECT SUM(grand_total_paise) FROM invoices i WHERE i.customer_id = c.id AND i.status = 'final'), 0)
              - COALESCE((SELECT SUM(amount_paise) FROM payments p WHERE p.customer_id = c.id AND p.direction = 'in'), 0)) balancePaise
        FROM customers c
       WHERE c.is_active = 1
    ) WHERE balancePaise > 0
     ORDER BY balancePaise DESC`).all() as ReportSummary['outstandingCustomers']

  const outstandingSuppliers = db.prepare(`
    SELECT * FROM (
      SELECT s.id, s.name, s.phone,
             (s.opening_balance_paise
              + COALESCE((SELECT SUM(total_paise) FROM purchases pu WHERE pu.supplier_id = s.id AND pu.status = 'final'), 0)
              - COALESCE((SELECT SUM(amount_paise) FROM payments p WHERE p.supplier_id = s.id AND p.direction = 'out'), 0)) balancePaise
        FROM suppliers s
       WHERE s.is_active = 1
    ) WHERE balancePaise > 0
     ORDER BY balancePaise DESC`).all() as ReportSummary['outstandingSuppliers']

  const grossProfit = sales.tax - cogs.s
  const netProfit = grossProfit - expenses.s
  const receivables = outstandingCustomers.reduce((a, b) => a + b.balancePaise, 0)
  const payables = outstandingSuppliers.reduce((a, b) => a + b.balancePaise, 0)

  return {
    fromDate, toDate,
    salesCount: sales.c,
    subtotalPaise: sales.sub,
    discountPaise: sales.disc,
    taxablePaise: sales.tax,
    cgstPaise: sales.cgst,
    sgstPaise: sales.sgst,
    igstPaise: sales.igst,
    totalSalesPaise: sales.total,
    collectedInPaise: collected.s,
    totalPurchasesPaise: purchases.s,
    paidOutPaise: paidOut.s,
    totalExpensesPaise: expenses.s,
    costOfGoodsPaise: cogs.s,
    grossProfitPaise: grossProfit,
    netProfitPaise: netProfit,
    gstBreakdown, topProducts, lowStock,
    stockValuePaise: stockAgg.v,
    receivablesPaise: receivables,
    payablesPaise: payables,
    outstandingCustomers, outstandingSuppliers
  }
}
