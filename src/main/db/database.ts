import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { LATEST_SCHEMA_VERSION, migrations } from './migrations'

export const DEFAULT_SETTINGS: Record<string, string> = {
  // Actual shop details for Sree Shanmuga Stores.
  company_name: 'SREE SHANMUGA STORES',
  brand_name: 'GPSCo',
  company_address: 'PUSHPA COMPLEX, OPPOSITE MADANA HOSPITAL, AVAYAMBALPURAM, MAYILADUTHURAI.',
  company_phone: '63741 89466',
  company_email: '',
  company_gstin: '33ASPPL2910F1ZY',
  company_state_code: '33',
  gst_enabled: '1',
  invoice_prefix: 'INV',
  invoice_footer: '',
  invoice_terms: '',
  default_copies: '1',
  margin_top_mm: '10', margin_right_mm: '10', margin_bottom_mm: '10', margin_left_mm: '10',
  print_scale_percent: '100',
  pdf_output_dir: '',
  auto_backup_enabled: '1',
  auto_backup_keep: '14'
}

let db: Database.Database | null = null
let dbPath = ''

export function applyPragmas(d: Database.Database): void {
  d.pragma('journal_mode = WAL')
  d.pragma('foreign_keys = ON')
  d.pragma('synchronous = NORMAL')
  d.pragma('busy_timeout = 5000')
}

export function runMigrations(d: Database.Database): number {
  const current = d.pragma('user_version', { simple: true }) as number
  if (current > LATEST_SCHEMA_VERSION) {
    throw new Error(`Database schema v${current} is newer than this app (v${LATEST_SCHEMA_VERSION}). Update the app.`)
  }
  for (const m of migrations.filter((x) => x.version > current)) {
    d.transaction(() => {
      d.exec(m.sql)
      d.pragma(`user_version = ${m.version}`)
    })()
  }
  const seed = d.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
  d.transaction(() => Object.entries(DEFAULT_SETTINGS).forEach(([k, v]) => seed.run(k, v)))()
  return d.pragma('user_version', { simple: true }) as number
}

export function openDatabase(path: string): Database.Database {
  mkdirSync(dirname(path), { recursive: true })
  const d = new Database(path)
  applyPragmas(d)
  runMigrations(d)
  db = d
  dbPath = path
  return d
}

export function getDb(): Database.Database {
  if (!db) throw new Error('Database not initialised')
  return db
}
export function getDbPath(): string { return dbPath }

export function closeDatabase(): void {
  if (db) {
    try { db.pragma('wal_checkpoint(TRUNCATE)') } catch { /* ignore */ }
    db.close()
    db = null
  }
}

export function localDateString(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
