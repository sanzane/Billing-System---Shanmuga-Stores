import Database from 'better-sqlite3'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { closeDatabase, getDb, getDbPath, openDatabase } from '../db/database'
import { LATEST_SCHEMA_VERSION } from '../db/migrations'
import type { BackupInfo, BackupValidation } from '@shared/ipc'

const REQUIRED_TABLES = ['products', 'customers', 'suppliers', 'invoices', 'invoice_items', 'settings', 'stock_movements']
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-')

let backupDir = ''
export function initBackups(dir: string): void { mkdirSync(dir, { recursive: true }); backupDir = dir }

function kindOf(name: string): BackupInfo['kind'] {
  return name.startsWith('auto-') ? 'auto' : name.startsWith('pre-restore-') ? 'pre-restore' : 'manual'
}

export function listBackups(): BackupInfo[] {
  if (!existsSync(backupDir)) return []
  return readdirSync(backupDir)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const path = join(backupDir, f)
      const st = statSync(path)
      return { fileName: f, path, sizeBytes: st.size, createdAt: st.mtime.toISOString(), kind: kindOf(f) }
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/**
 * Uses SQLite's online backup API, which produces a consistent, self-contained file even in WAL mode
 * (a plain file copy would miss data still sitting in the -wal file).
 */
export async function createBackup(kind: BackupInfo['kind'] = 'manual', destPath?: string): Promise<BackupInfo> {
  const dest = destPath ?? join(backupDir, `${kind === 'manual' ? 'manual' : kind}-${stamp()}.db`)
  await getDb().backup(dest)
  // The copy inherits WAL mode; switch it to a single self-contained file (no -wal/-shm sidecars).
  const copy = new Database(dest)
  try { copy.pragma('journal_mode = DELETE') } finally { copy.close() }
  const v = validateBackup(dest)
  if (!v.ok) {
    rmSync(dest, { force: true })
    throw new Error(`Backup failed validation: ${v.message}`)
  }
  const st = statSync(dest)
  return { fileName: dest.split(/[\\/]/).pop()!, path: dest, sizeBytes: st.size, createdAt: st.mtime.toISOString(), kind }
}

export function validateBackup(path: string): BackupValidation {
  let d: Database.Database | null = null
  try {
    if (!existsSync(path)) return { ok: false, message: 'File not found' }
    d = new Database(path, { readonly: true, fileMustExist: true })
    const integrity = d.pragma('integrity_check', { simple: true })
    if (integrity !== 'ok') return { ok: false, message: `Integrity check failed: ${String(integrity)}` }
    const tables = new Set((d.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as { name: string }[]).map((t) => t.name))
    const missing = REQUIRED_TABLES.filter((t) => !tables.has(t))
    if (missing.length) return { ok: false, message: `Not a Shanmuga Stores backup (missing: ${missing.join(', ')})` }
    const schemaVersion = d.pragma('user_version', { simple: true }) as number
    if (schemaVersion > LATEST_SCHEMA_VERSION) return { ok: false, message: 'Backup is from a newer version of the app', schemaVersion }
    return { ok: true, message: 'Backup is valid', schemaVersion }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  } finally {
    d?.close()
  }
}

/** Validates, takes a safety backup of current data, then swaps the database file. */
export async function restoreBackup(path: string): Promise<void> {
  const v = validateBackup(path)
  if (!v.ok) throw new Error(v.message)
  await createBackup('pre-restore')
  const target = getDbPath()
  closeDatabase()
  try {
    for (const ext of ['-wal', '-shm']) rmSync(target + ext, { force: true })
    copyFileSync(path, target)
  } finally {
    openDatabase(target) // reapplies pragmas and any newer migrations
  }
}

export function pruneAutoBackups(keep: number): void {
  const autos = listBackups().filter((b) => b.kind === 'auto')
  autos.slice(Math.max(keep, 1)).forEach((b) => rmSync(b.path, { force: true }))
}

/** Creates an automatic backup if the newest one is older than `minHours`. */
export async function runAutoBackupIfDue(enabled: boolean, keep: number, minHours = 20): Promise<BackupInfo | null> {
  if (!enabled) return null
  const newest = listBackups().find((b) => b.kind === 'auto')
  if (newest && Date.now() - new Date(newest.createdAt).getTime() < minHours * 3600_000) return null
  const info = await createBackup('auto')
  pruneAutoBackups(keep)
  return info
}
