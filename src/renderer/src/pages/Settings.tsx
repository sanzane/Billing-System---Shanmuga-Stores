import { useEffect, useState, type ReactNode } from 'react'
import type { ExportTable, SettingsMap } from '@shared/ipc'
import PageHeader from '@/components/PageHeader'
import { call, errorMessage, useCall } from '@/lib/api'

const COMPANY: [string, string, string][] = [
  ['company_name', 'Shop name', 'Sri Shanmuga Stores'],
  ['brand_name', 'Brand name', 'GPSCo'],
  ['company_address', 'Address', 'Enter your shop address'],
  ['company_phone', 'Phone', ''],
  ['company_email', 'Email', ''],
  ['company_gstin', 'GSTIN', 'Enter your GST number'],
  ['company_state_code', 'State code (for GST)', 'e.g. 33']
]
const PRINT: [string, string][] = [
  ['default_copies', 'Copies'], ['print_scale_percent', 'Scale %'],
  ['margin_top_mm', 'Top margin (mm)'], ['margin_right_mm', 'Right margin (mm)'],
  ['margin_bottom_mm', 'Bottom margin (mm)'], ['margin_left_mm', 'Left margin (mm)']
]
const EXPORTS: ExportTable[] = ['products', 'customers', 'suppliers', 'invoices', 'payments', 'expenses', 'stock_movements']
const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="panel"><h2 className="border-b border-slate-200 px-4 py-2.5 text-sm font-semibold text-navy-900">{title}</h2><div className="p-4">{children}</div></section>
}

export default function Settings() {
  const settings = useCall('settings:get')
  const backups = useCall('backup:list')
  const info = useCall('app:info')
  const printers = useCall('printers:list')
  const [form, setForm] = useState<SettingsMap>({})
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => { if (settings.data) setForm(settings.data) }, [settings.data])
  const say = (ok: boolean, text: string) => setMsg({ ok, text })
  const run = async (fn: () => Promise<string | void>) => {
    try { const t = await fn(); if (t) say(true, t) } catch (e) { say(false, errorMessage(e)) }
  }
  const field = (k: string) => ({ value: form[k] ?? '', onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) })

  return (
    <>
      <PageHeader title="Settings & Backup" subtitle="Company details, printing and data safety" />
      <div className="max-w-4xl space-y-5 p-6">
        {msg && <div className={`rounded border px-3 py-2 text-sm ${msg.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`}>{msg.text}</div>}

        <Section title="Company details (shown on invoices)">
          <div className="grid grid-cols-2 gap-3">
            {COMPANY.map(([k, label, ph]) => (
              <div key={k} className={k === 'company_address' ? 'col-span-2' : ''}>
                <label className="label">{label}</label><input className="input" placeholder={ph} {...field(k)} />
              </div>
            ))}
            <div className="col-span-2 flex items-center gap-2">
              <input id="gst" type="checkbox" checked={form.gst_enabled === '1'} onChange={(e) => setForm({ ...form, gst_enabled: e.target.checked ? '1' : '0' })} />
              <label htmlFor="gst" className="text-sm">Charge GST on bills (turn off for non-GST billing)</label>
            </div>
          </div>
          <button className="btn btn-primary mt-4" onClick={() => run(async () => { setForm(await call('settings:set', form)); return 'Settings saved.' })}>Save settings</button>
        </Section>

        <Section title="Printing">
          <p className="mb-3 text-sm text-slate-500">Invoices print on A4 portrait in black and white. Choose the printer when you print.</p>
          <div className="mb-3 text-sm">
            <span className="font-medium">Printers found on this PC: </span>
            {printers.data?.length ? printers.data.map((p) => p.displayName + (p.isDefault ? ' (default)' : '')).join(', ') : 'none detected'}
          </div>
          <div className="grid grid-cols-3 gap-3">
            {PRINT.map(([k, label]) => <div key={k}><label className="label">{label}</label><input className="input" inputMode="decimal" {...field(k)} /></div>)}
          </div>
          <div className="mt-4 border-t border-slate-200 pt-3">
            <label className="label">Saved invoice PDFs folder</label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                className="input flex-1 min-w-[220px]"
                readOnly
                value={form.pdf_output_dir || info.data?.invoiceDir || ''}
                placeholder="Default invoices folder"
              />
              <button className="btn" type="button" onClick={() => run(async () => {
                const dir = await call('settings:pick-pdf-dir')
                if (!dir) return
                setForm((prev) => ({ ...prev, pdf_output_dir: dir }))
                return `Invoice PDFs will now be saved to: ${dir}`
              })}>Choose folder…</button>
              <button className="btn" type="button" onClick={() => run(async () => {
                const updated = await call('settings:set', { pdf_output_dir: '' })
                setForm(updated)
                return 'Reset to default invoices folder.'
              })}>Use default</button>
              <button className="btn" type="button" onClick={() => call('shell:open-folder', 'invoices')}>Open folder</button>
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-400">Press “Save settings” above to keep margin/copy changes.</p>
        </Section>

        <Section title="Backup & restore">
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" onClick={() => run(async () => { const b = await call('backup:create'); backups.reload(); return `Backup saved: ${b.fileName}` })}>Back up now</button>
            <button className="btn" onClick={() => run(async () => { const r = await call('backup:restore-pick'); backups.reload(); settings.reload(); return r.message })}>Restore from a backup…</button>
            <button className="btn" onClick={() => call('shell:open-folder', 'backups')}>Open backup folder</button>
          </div>
          <p className="mt-2 text-xs text-slate-500">An automatic backup is made when the app starts (at most once a day). Restoring first saves your current data as a safety backup.</p>
          <table className="mt-3 w-full text-sm">
            <thead><tr><th className="th">File</th><th className="th">Type</th><th className="th text-right">Size</th><th className="th">Made on</th></tr></thead>
            <tbody>
              {backups.data?.map((b) => (
                <tr key={b.path}><td className="td">{b.fileName}</td><td className="td capitalize">{b.kind}</td><td className="td text-right">{kb(b.sizeBytes)}</td><td className="td">{new Date(b.createdAt).toLocaleString()}</td></tr>
              ))}
              {backups.data?.length === 0 && <tr><td className="td text-slate-500" colSpan={4}>No backups yet.</td></tr>}
            </tbody>
          </table>
        </Section>

        <Section title="Export data (CSV)">
          <div className="flex flex-wrap gap-2">
            {EXPORTS.map((t) => (
              <button key={t} className="btn" onClick={() => run(async () => { const r = await call('export:csv', t); return r ? `Exported ${r.rows} rows to ${r.path}` : undefined })}>{t.replace('_', ' ')}</button>
            ))}
          </div>
        </Section>

        <details className="panel">
          <summary className="cursor-pointer px-4 py-2.5 text-sm font-semibold text-navy-900">Technical details</summary>
          {info.data && (
            <dl className="grid grid-cols-[10rem_1fr] gap-y-1 border-t border-slate-200 p-4 text-sm">
              <dt className="text-slate-500">App version</dt><dd>{info.data.version}</dd>
              <dt className="text-slate-500">Database file</dt><dd className="break-all">{info.data.databasePath}</dd>
              <dt className="text-slate-500">Schema version</dt><dd>{info.data.schemaVersion}</dd>
              <dt className="text-slate-500">Journal mode</dt><dd>{info.data.journalMode}</dd>
              <dt className="text-slate-500">Backups folder</dt><dd className="break-all">{info.data.backupDir}</dd>
              <dt className="text-slate-500">Invoice PDFs</dt><dd className="break-all">{info.data.invoiceDir}</dd>
            </dl>
          )}
        </details>
      </div>
    </>
  )
}
