import { getDb } from '../db/database'
import type { ExpenseFilter, ExpenseInput, ExpenseRecord } from '@shared/ipc'

export function listExpenses(filter: ExpenseFilter = {}): ExpenseRecord[] {
  const where: string[] = []
  const params: unknown[] = []
  if (filter.fromDate) { where.push('expense_date >= ?'); params.push(filter.fromDate) }
  if (filter.toDate) { where.push('expense_date <= ?'); params.push(filter.toDate) }
  if (filter.category?.trim()) { where.push('category = ? COLLATE NOCASE'); params.push(filter.category.trim()) }
  return getDb().prepare(`
    SELECT id, expense_date expenseDate, category, description, amount_paise amountPaise, method, created_at createdAt
      FROM expenses
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY expense_date DESC, id DESC`).all(...params) as ExpenseRecord[]
}

export function saveExpense(input: ExpenseInput): ExpenseRecord {
  const category = input.category.trim()
  if (!category) throw new Error('Category is required')
  const amount = Math.round(input.amountPaise)
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Amount must be greater than zero')
  const db = getDb()
  let id: number
  if (input.id) {
    db.prepare(`
      UPDATE expenses SET expense_date=?, category=?, description=?, amount_paise=?, method=?,
        updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(
      input.expenseDate, category, input.description?.trim() || null, amount, input.method, input.id
    )
    id = input.id
  } else {
    const res = db.prepare(`
      INSERT INTO expenses (expense_date, category, description, amount_paise, method)
      VALUES (?,?,?,?,?)`).run(input.expenseDate, category, input.description?.trim() || null, amount, input.method)
    id = Number(res.lastInsertRowid)
  }
  return db.prepare(`
    SELECT id, expense_date expenseDate, category, description, amount_paise amountPaise, method, created_at createdAt
      FROM expenses WHERE id = ?`).get(id) as ExpenseRecord
}

export function deleteExpense(id: number): void {
  getDb().prepare('DELETE FROM expenses WHERE id = ?').run(id)
}
