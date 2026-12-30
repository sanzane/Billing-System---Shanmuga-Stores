import { app } from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

/** Everything lives under Electron's persistent userData (%APPDATA%\sri-shanmuga-stores on Windows). */
export function dataPaths() {
  const root = app.getPath('userData')
  const p = {
    root,
    db: join(root, 'data', 'shanmuga.db'),
    backups: join(root, 'backups'),
    invoices: join(root, 'invoices'),
    exports: join(root, 'exports')
  }
  for (const d of [join(root, 'data'), p.backups, p.invoices, p.exports]) mkdirSync(d, { recursive: true })
  return p
}
