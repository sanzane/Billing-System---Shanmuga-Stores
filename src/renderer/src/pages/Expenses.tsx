import { useEffect, useState } from 'react'
import { formatINR } from '@shared/money'
import type { ExpenseRecord, PaymentMethod } from '@shared/ipc'
import PageHeader from '@/components/PageHeader'
import { Icon } from '@/components/Icons'
import { call, errorMessage } from '@/lib/api'
import { EXPENSE_CATEGORIES, monthStartISO, paiseInputValue, safeRupeesToPaise, todayISO } from '@/lib/format'

interface FormState {
  id?: number; expenseDate: string; category: string; description: string; amount: string; method: PaymentMethod
}

const emptyForm = (): FormState => ({
  expenseDate: todayISO(), category: EXPENSE_CATEGORIES[0], description: '', amount: '', method: 'cash'
})

export default function Expenses() {
  const [rows, setRows] = useState<ExpenseRecord[]>([])
  const [fromDate, setFromDate] = useState(monthStartISO())
  const [toDate, setToDate] = useState(todayISO())
  const [catFilter, setCatFilter] = useState('')
  const [form, setForm] = useState<FormState | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = async () => {
    try {
      setRows(await call('expenses:list', { fromDate: fromDate || undefined, toDate: toDate || undefined, category: catFilter || undefined }))
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }
  useEffect(() => { load() }, [fromDate, toDate, catFilter])

  const save = async () => {
    if (!form) return
    try {
      await call('expenses:save', {
        id: form.id, expenseDate: form.expenseDate, category: form.category,
        description: form.description || null, amountPaise: safeRupeesToPaise(form.amount), method: form.method
      })
      setForm(null); setMsg({ ok: true, text: 'Expense saved.' }); await load()
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  const remove = async (id: number) => {
    try {
      await call('expenses:delete', id)
      setMsg({ ok: true, text: 'Expense deleted.' }); await load()
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  const total = rows.reduce((a, b) => a + b.amountPaise, 0)

  return (
    <>
      <PageHeader
        title="Expenses"
        subtitle={`${rows.length} entr${rows.length === 1 ? 'y' : 'ies'} · Total ${formatINR(total)}`}
        actions={<button className="btn btn-primary" onClick={() => setForm(emptyForm())}><Icon name="plus" /> Add Expense</button>}
      />
      <div className="space-y-4 p-6">
        {msg && <div className={`rounded border px-3 py-2 text-sm ${msg.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`}>{msg.text}</div>}
        <div className="flex flex-wrap gap-2">
          <input className="input w-auto" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          <input className="input w-auto" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          <select className="input w-auto" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
            <option value="">All categories</option>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        <div className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Date</th><th className="th">Category</th><th className="th">Description</th>
                <th className="th">Method</th><th className="th text-right">Amount</th><th className="th text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="td text-slate-600">{r.expenseDate}</td>
                  <td className="td font-medium text-navy-900">{r.category}</td>
                  <td className="td text-slate-600">{r.description || '—'}</td>
                  <td className="td uppercase text-xs">{r.method}</td>
                  <td className="td text-right font-medium">{formatINR(r.amountPaise)}</td>
                  <td className="td text-right space-x-1">
                    <button className="btn px-2 py-1 text-xs" onClick={() => setForm({
                      id: r.id, expenseDate: r.expenseDate, category: r.category,
                      description: r.description ?? '', amount: paiseInputValue(r.amountPaise), method: r.method
                    })}>Edit</button>
                    <button className="btn px-2 py-1 text-xs text-red-700" onClick={() => remove(r.id)}>Delete</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td className="td py-8 text-center text-slate-500" colSpan={6}>No expenses in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="panel w-full max-w-md p-5 space-y-3">
            <h2 className="text-base font-semibold text-navy-900">{form.id ? 'Edit Expense' : 'Add Expense'}</h2>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Date</label><input className="input" type="date" value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} /></div>
              <div>
                <label className="label">Method</label>
                <select className="input" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as PaymentMethod })}>
                  <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option><option value="cheque">Cheque</option><option value="other">Other</option>
                </select>
              </div>
            </div>
            <div>
              <label className="label">Category</label>
              <select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div><label className="label">Amount (₹) *</label><input className="input" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
            <div><label className="label">Description</label><input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn" onClick={() => setForm(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={save}>Save</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
