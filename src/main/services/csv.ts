import { writeFileSync } from 'node:fs'
import { getDb } from '../db/database'
import type { ExportTable } from '@shared/ipc'

const TABLES: ExportTable[] = ['products', 'customers', 'suppliers', 'invoices', 'expenses', 'stock_movements', 'payments']

export function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return ''
  let s = String(v)
  if (/^[=+\-@]/.test(s) && typeof v === 'string') s = `'${s}` // neutralise spreadsheet formula injection
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows: Record<string, unknown>[], columns?: string[]): string {
  const cols = columns ?? (rows[0] ? Object.keys(rows[0]) : [])
  return [cols.join(','), ...rows.map((r) => cols.map((c) => csvEscape(r[c])).join(','))].join('\r\n') + '\r\n'
}

export function exportTableCsv(table: ExportTable, destPath: string): number {
  if (!TABLES.includes(table)) throw new Error('Table not exportable')
  const info = getDb().prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  const rows = getDb().prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[]
  // UTF-8 BOM so Excel reads rupee signs / Tamil text correctly
  writeFileSync(destPath, '﻿' + toCsv(rows, info.map((c) => c.name)), 'utf8')
  return rows.length
}
