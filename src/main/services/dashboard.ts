import { getDb, localDateString } from '../db/database'
import type { DashboardSummary } from '@shared/ipc'

export function getDashboardSummary(): DashboardSummary {
  const db = getDb()
  const today = localDateString()
  const one = <T>(sql: string, ...p: unknown[]) => db.prepare(sql).get(...p) as T

  const sales = one<{ s: number; c: number }>(
    `SELECT COALESCE(SUM(grand_total_paise),0) s, COUNT(*) c FROM invoices WHERE invoice_date=? AND status='final'`, today)
  const collected = one<{ s: number }>(
    `SELECT COALESCE(SUM(amount_paise),0) s FROM payments WHERE direction='in' AND payment_date=?`, today)
  const outstanding = one<{ s: number }>(
    `SELECT COALESCE(SUM(grand_total_paise - amount_paid_paise),0) s FROM invoices WHERE status='final' AND payment_status<>'paid'`)
  const expenses = one<{ s: number }>(`SELECT COALESCE(SUM(amount_paise),0) s FROM expenses WHERE expense_date=?`, today)
  // Estimated gross profit = taxable sales value - (qty in base units x cost per base unit at sale time)
  const profit = one<{ s: number }>(
    `SELECT COALESCE(SUM(ii.taxable_paise - ROUND(ii.quantity * ii.factor_to_base * ii.cost_price_paise)),0) s
       FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
      WHERE i.invoice_date=? AND i.status='final'`, today)

  const lowStock = (db.prepare(
    `SELECT id, name, stock_qty stockQty, min_stock minStock, base_unit unit FROM products
      WHERE is_active=1 AND stock_qty <= min_stock ORDER BY (stock_qty - min_stock), name LIMIT 20`
  ).all()) as DashboardSummary['lowStock']

  const recent = (db.prepare(
    `SELECT * FROM (
       SELECT id, 'invoice' kind, invoice_no || ' · ' || customer_name label, grand_total_paise amountPaise, created_at at
         FROM invoices WHERE status='final'
       UNION ALL
       SELECT id, 'payment', CASE direction WHEN 'in' THEN 'Payment received (' ELSE 'Payment made (' END || method || ')',
              amount_paise, created_at FROM payments
       UNION ALL
       SELECT id, 'expense', category, amount_paise, created_at FROM expenses
     ) ORDER BY at DESC LIMIT 10`
  ).all()) as DashboardSummary['recent']

  return {
    date: today, salesPaise: sales.s, invoiceCount: sales.c, collectedPaise: collected.s,
    outstandingPaise: outstanding.s, expensesPaise: expenses.s, grossProfitPaise: profit.s, lowStock, recent
  }
}
