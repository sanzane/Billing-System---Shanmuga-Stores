import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { closeDatabase, getDb, openDatabase } from '../src/main/db/database'
import { createBackup, initBackups, restoreBackup, validateBackup } from '../src/main/services/backup'

const dir = mkdtempSync(join(tmpdir(), 'shanmuga-test-'))
afterAll(() => { closeDatabase(); rmSync(dir, { recursive: true, force: true }) })

describe('backup service', () => {
  it('backs up a WAL database (including unflushed data), validates, and restores', async () => {
    openDatabase(join(dir, 'data', 't.db'))
    initBackups(join(dir, 'backups'))
    getDb().prepare(`INSERT INTO customers (name) VALUES ('Before backup')`).run() // still in WAL
    const b = await createBackup('manual')
    expect(validateBackup(b.path).ok).toBe(true)
    expect(readdirSync(join(dir, 'backups')).filter((f) => !f.endsWith('.db'))).toEqual([]) // no sidecars

    getDb().prepare(`INSERT INTO customers (name) VALUES ('After backup')`).run()
    await restoreBackup(b.path)
    const names = (getDb().prepare('SELECT name FROM customers').all() as { name: string }[]).map((r) => r.name)
    expect(names).toEqual(['Before backup'])
    expect(readdirSync(join(dir, 'backups')).some((f) => f.startsWith('pre-restore-'))).toBe(true)
  })
  it('rejects non-backup files', () => {
    expect(validateBackup(join(dir, 'missing.db')).ok).toBe(false)
  })
})
