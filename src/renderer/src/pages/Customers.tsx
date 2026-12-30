import { useEffect, useState } from 'react'
import { formatINR } from '@shared/money'
import type { Customer, StatementEntry } from '@shared/ipc'
import PageHeader from '@/components/PageHeader'
import { Icon } from '@/components/Icons'
import { call, errorMessage } from '@/lib/api'
import { paiseInputValue, safeRupeesToPaise } from '@/lib/format'

interface FormState {
  id?: number; name: string; phone: string; email: string; address: string
  stateCode: string; gstin: string; customerType: 'retail' | 'wholesale'
  openingBalance: string; notes: string; isActive: boolean
}

const emptyForm = (): FormState => ({
  name: '', phone: '', email: '', address: '', stateCode: '33', gstin: '',
  customerType: 'retail', openingBalance: '0', notes: '', isActive: true
})

export default function Customers() {
  const [rows, setRows] = useState<Customer[]>([])
  const [search, setSearch] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [form, setForm] = useState<FormState | null>(null)
  const [stmtTarget, setStmtTarget] = useState<Customer | null>(null)
  const [stmt, setStmt] = useState<StatementEntry[]>([])

  const load = async () => {
    try { setRows(await call('customers:list', search, true)) } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }
  useEffect(() => { load() }, [search])

  const openEdit = (c: Customer) => setForm({
    id: c.id, name: c.name, phone: c.phone ?? '', email: c.email ?? '', address: c.address ?? '',
    stateCode: c.stateCode ?? '', gstin: c.gstin ?? '', customerType: c.customerType,
    openingBalance: paiseInputValue(c.openingBalancePaise), notes: c.notes ?? '', isActive: c.isActive
  })

  const save = async () => {
    if (!form) return
    try {
      await call('customers:save', {
        id: form.id, name: form.name, phone: form.phone || null, email: form.email || null,
        address: form.address || null, stateCode: form.stateCode || null, gstin: form.gstin || null,
        customerType: form.customerType, openingBalancePaise: safeRupeesToPaise(form.openingBalance),
        notes: form.notes || null, isActive: form.isActive
      })
      setForm(null); setMsg({ ok: true, text: 'Customer saved.' }); await load()
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  const openStmt = async (c: Customer) => {
    setStmtTarget(c)
    setStmt(await call('customers:statement', c.id))
  }

  const totalDue = rows.reduce((a, b) => a + Math.max(0, b.outstandingPaise), 0)

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle={`${rows.length} customer${rows.length === 1 ? '' : 's'} · Total receivable ${formatINR(totalDue)}`}
        actions={<button className="btn btn-primary" onClick={() => setForm(emptyForm())}><Icon name="plus" /> Add Customer</button>}
      />
      <div className="space-y-4 p-6">
        {msg && <div className={`rounded border px-3 py-2 text-sm ${msg.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`}>{msg.text}</div>}
        <input className="input max-w-sm" placeholder="Search by name, phone or GSTIN…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Name</th><th className="th">Phone</th><th className="th">Type</th>
                <th className="th">GSTIN</th><th className="th text-right">Outstanding</th><th className="th text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className={!c.isActive ? 'opacity-50' : ''}>
                  <td className="td font-medium text-navy-900">{c.name}</td>
                  <td className="td text-slate-600">{c.phone || '—'}</td>
                  <td className="td capitalize">{c.customerType}</td>
                  <td className="td text-slate-600">{c.gstin || '—'}</td>
                  <td className={`td text-right font-medium ${c.outstandingPaise > 0 ? 'text-amber-700' : 'text-slate-600'}`}>{formatINR(c.outstandingPaise)}</td>
                  <td className="td text-right space-x-1">
                    <button className="btn px-2 py-1 text-xs" onClick={() => openEdit(c)}>Edit</button>
                    <button className="btn px-2 py-1 text-xs" onClick={() => openStmt(c)}>Statement</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td className="td py-8 text-center text-slate-500" colSpan={6}>No customers yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="panel w-full max-w-lg p-5">
            <h2 className="text-base font-semibold text-navy-900">{form.id ? 'Edit Customer' : 'Add Customer'}</h2>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="col-span-2"><label className="label">Name *</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div><label className="label">Phone</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
              <div>
                <label className="label">Type</label>
                <select className="input" value={form.customerType} onChange={(e) => setForm({ ...form, customerType: e.target.value as 'retail' | 'wholesale' })}>
                  <option value="retail">Retail</option>
                  <option value="wholesale">Wholesale</option>
                </select>
              </div>
              <div className="col-span-2"><label className="label">Address</label><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
              <div><label className="label">GSTIN</label><input className="input" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} /></div>
              <div><label className="label">State code</label><input className="input" placeholder="e.g. 33" value={form.stateCode} onChange={(e) => setForm({ ...form, stateCode: e.target.value })} /></div>
              <div><label className="label">Opening balance (₹)</label><input className="input" inputMode="decimal" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} /></div>
              <div><label className="label">Email</label><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
              <div className="col-span-2"><label className="label">Notes</label><input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
              <div className="col-span-2 flex items-center gap-2">
                <input id="c-active" type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
                <label htmlFor="c-active" className="text-sm">Active</label>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button className="btn" onClick={() => setForm(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={save}>Save</button>
            </div>
          </div>
        </div>
      )}

      {stmtTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="panel max-h-[85vh] w-full max-w-2xl overflow-y-auto p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-navy-900">Statement · {stmtTarget.name}</h2>
              <button className="btn px-2 py-1 text-xs" onClick={() => setStmtTarget(null)}>Close</button>
            </div>
            <p className="mt-1 text-xs text-slate-500">Current outstanding: {formatINR(stmtTarget.outstandingPaise)}</p>
            <table className="mt-3 w-full text-sm">
              <thead><tr><th className="th">Date</th><th className="th">Particulars</th><th className="th">Ref</th><th className="th text-right">Billed</th><th className="th text-right">Received</th><th className="th text-right">Balance</th></tr></thead>
              <tbody>
                {stmt.map((s, i) => (
                  <tr key={i}>
                    <td className="td text-xs text-slate-500">{s.date || '—'}</td>
                    <td className="td">{s.kind}</td>
                    <td className="td text-slate-600">{s.reference}</td>
                    <td className="td text-right">{s.debitPaise ? formatINR(s.debitPaise) : '—'}</td>
                    <td className="td text-right text-green-700">{s.creditPaise ? formatINR(s.creditPaise) : '—'}</td>
                    <td className="td text-right font-medium">{formatINR(s.balancePaise)}</td>
                  </tr>
                ))}
                {stmt.length === 0 && <tr><td className="td text-slate-500" colSpan={6}>No transactions yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}
