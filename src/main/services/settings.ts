import { getDb } from '../db/database'
import type { SettingsMap } from '@shared/ipc'

export function getSettings(): SettingsMap {
  const rows = getDb().prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  return Object.fromEntries(rows.map((r) => [r.key, r.value]))
}

export function setSettings(patch: SettingsMap): SettingsMap {
  const db = getDb()
  const known = new Set((db.prepare('SELECT key FROM settings').all() as { key: string }[]).map((r) => r.key))
  const up = db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
  db.transaction(() => {
    for (const [k, v] of Object.entries(patch)) {
      if (!known.has(k)) throw new Error(`Unknown setting: ${k}`)
      up.run(k, String(v))
    }
  })()
  return getSettings()
}
