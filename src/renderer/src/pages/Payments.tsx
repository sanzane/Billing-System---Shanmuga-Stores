import { useEffect, useState } from 'react'
import { formatINR } from '@shared/money'
import type { Customer, InvoiceSummary, PaymentMethod, PaymentRecord, PurchaseSummary, Supplier } from '@shared/ipc'
import PageHeader from '@/components/PageHeader'
import { Icon } from '@/components/Icons'
import { call, errorMessage } from '@/lib/api'
import { safeRupeesToPaise, todayISO } from '@/lib/format'

export default function Payments() {
  const [rows, setRows] = useState<PaymentRecord[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [unpaidInvoices, setUnpaidInvoices] = useState<InvoiceSummary[]>([])
  const [unpaidPurchases, setUnpaidPurchases] = useState<PurchaseSummary[]>([])

  const [dirFilter, setDirFilter] = useState<'all' | 'in' | 'out'>('all')
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [open, setOpen] = useState(false)

  const [direction, setDirection] = useState<'in' | 'out'>('in')
  const [partyId, setPartyId] = useState('')
  const [refDocId, setRefDocId] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [amount, setAmount] = useState('')
  const [paymentDate, setPaymentDate] = useState(todayISO())
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')

  const load = async () => {
    try {
      const [pay, c, s, inv, pur] = await Promise.all([
        call('payments:list', { direction: dirFilter, method: methodFilter, fromDate: fromDate || undefined, toDate: toDate || undefined }),
        call('customers:list', '', false),
        call('suppliers:list', '', false),
        call('invoices:list', { status: 'final' }),
        call('purchases:list', '')
      ])
      setRows(pay); setCustomers(c); setSuppliers(s)
      setUnpaidInvoices(inv.filter((i) => i.paymentStatus !== 'paid'))
      setUnpaidPurchases(pur.filter((p) => p.status === 'final' && p.paymentStatus !== 'paid'))
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }
  useEffect(() => { load() }, [dirFilter, methodFilter, fromDate, toDate])

  const save = async () => {
    try {
      await call('payments:create', {
        direction,
        customerId: direction === 'in' && partyId ? Number(partyId) : null,
        supplierId: direction === 'out' && partyId ? Number(partyId) : null,
        invoiceId: direction === 'in' && refDocId ? Number(refDocId) : null,
        purchaseId: direction === 'out' && refDocId ? Number(refDocId) : null,
        method, amountPaise: safeRupeesToPaise(amount), paymentDate,
        reference: reference || null, notes: notes || null
      })
      setOpen(false); setAmount(''); setReference(''); setNotes(''); setRefDocId(''); setPartyId('')
      setMsg({ ok: true, text: 'Payment saved.' }); await load()
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  const totalIn = rows.filter((r) => r.direction === 'in').reduce((a, b) => a + b.amountPaise, 0)
  const totalOut = rows.filter((r) => r.direction === 'out').reduce((a, b) => a + b.amountPaise, 0)

  return (
    <>
      <PageHeader
        title="Payments"
        subtitle={`Received ${formatINR(totalIn)} · Paid ${formatINR(totalOut)}`}
        actions={<button className="btn btn-primary" onClick={() => setOpen(true)}><Icon name="plus" /> Record Payment</button>}
      />
      <div className="space-y-4 p-6">
        {msg && <div className={`rounded border px-3 py-2 text-sm ${msg.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`}>{msg.text}</div>}
        <div className="flex flex-wrap gap-2">
          <select className="input w-auto" value={dirFilter} onChange={(e) => setDirFilter(e.target.value as 'all' | 'in' | 'out')}>
            <option value="all">All directions</option><option value="in">Received (in)</option><option value="out">Paid (out)</option>
          </select>
          <select className="input w-auto" value={methodFilter} onChange={(e) => setMethodFilter(e.target.value as 'all' | PaymentMethod)}>
            <option value="all">All methods</option><option value="cash">Cash</option><option value="upi">UPI</option>
            <option value="bank">Bank</option><option value="cheque">Cheque</option><option value="other">Other</option>
          </select>
          <input className="input w-auto" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          <input className="input w-auto" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        </div>

        <div className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Date</th><th className="th">Type</th><th className="th">Party</th>
                <th className="th">Against</th><th className="th">Method</th><th className="th">Ref</th>
                <th className="th text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="td text-slate-600">{r.paymentDate}</td>
                  <td className="td">{r.direction === 'in' ? <span className="text-green-700 font-medium">Received</span> : <span className="text-amber-700 font-medium">Paid</span>}</td>
                  <td className="td">{r.direction === 'in' ? (r.customerName || 'Walk-in') : (r.supplierName || 'Supplier')}</td>
                  <td className="td text-slate-600">{r.invoiceNo || (r.purchaseId ? `Purchase #${r.purchaseId}` : '—')}</td>
                  <td className="td uppercase text-xs">{r.method}</td>
                  <td className="td text-slate-600">{r.reference || '—'}</td>
                  <td className={`td text-right font-medium ${r.direction === 'in' ? 'text-green-700' : 'text-amber-700'}`}>{formatINR(r.amountPaise)}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td className="td py-8 text-center text-slate-500" colSpan={7}>No payments recorded yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="panel w-full max-w-md p-5 space-y-3">
            <h2 className="text-base font-semibold text-navy-900">Record Payment</h2>
            <div className="flex gap-2">
              <button type="button" className={`btn flex-1 ${direction === 'in' ? 'btn-primary' : ''}`} onClick={() => { setDirection('in'); setPartyId(''); setRefDocId('') }}>Receive from customer</button>
              <button type="button" className={`btn flex-1 ${direction === 'out' ? 'btn-primary' : ''}`} onClick={() => { setDirection('out'); setPartyId(''); setRefDocId('') }}>Pay supplier</button>
            </div>
            <div>
              <label className="label">{direction === 'in' ? 'Customer' : 'Supplier'}</label>
              <select className="input" value={partyId} onChange={(e) => setPartyId(e.target.value)}>
                <option value="">Select…</option>
                {direction === 'in'
                  ? customers.map((c) => <option key={c.id} value={c.id}>{c.name} (due {formatINR(c.outstandingPaise)})</option>)
                  : suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} (due {formatINR(s.payablePaise)})</option>)}
              </select>
            </div>
            <div>
              <label className="label">Against {direction === 'in' ? 'invoice' : 'purchase'} (optional)</label>
              <select className="input" value={refDocId} onChange={(e) => {
                setRefDocId(e.target.value)
                if (direction === 'in') {
                  const inv = unpaidInvoices.find((i) => i.id === Number(e.target.value))
                  if (inv) {
                    setAmount(((inv.grandTotalPaise - inv.amountPaidPaise) / 100).toFixed(2))
                    if (inv.customerId) setPartyId(String(inv.customerId))
                  }
                } else {
                  const p = unpaidPurchases.find((x) => x.id === Number(e.target.value))
                  if (p) {
                    setAmount(((p.totalPaise - p.amountPaidPaise) / 100).toFixed(2))
                    if (p.supplierId) setPartyId(String(p.supplierId))
                  }
                }
              }}>
                <option value="">None (on account)</option>
                {direction === 'in'
                  ? unpaidInvoices.map((i) => <option key={i.id} value={i.id}>{i.invoiceNo} · {i.customerName} (bal {formatINR(i.grandTotalPaise - i.amountPaidPaise)})</option>)
                  : unpaidPurchases.map((p) => <option key={p.id} value={p.id}>#{p.id} · {p.supplierName} (bal {formatINR(p.totalPaise - p.amountPaidPaise)})</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Amount (₹) *</label><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
              <div><label className="label">Date</label><input className="input" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Method</label>
                <select className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                  <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option><option value="cheque">Cheque</option><option value="other">Other</option>
                </select>
              </div>
              <div><label className="label">Reference</label><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></div>
            </div>
            <div><label className="label">Notes</label><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={save}>Save Payment</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
