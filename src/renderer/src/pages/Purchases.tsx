import { useEffect, useState } from 'react'
import { formatINR, taxFor } from '@shared/money'
import type { PaymentMethod, Product, PurchaseDetail, PurchaseSummary, Supplier } from '@shared/ipc'
import PageHeader from '@/components/PageHeader'
import { Icon } from '@/components/Icons'
import { call, errorMessage } from '@/lib/api'
import { GST_RATES_BP, safeRupeesToPaise, todayISO } from '@/lib/format'

interface PLine {
  key: string
  productId: number | null
  productName: string
  unitName: string
  factorToBase: number
  quantity: string
  cost: string
  gstRateBp: number
}

export default function Purchases() {
  const [rows, setRows] = useState<PurchaseSummary[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [search, setSearch] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [openNew, setOpenNew] = useState(false)
  const [detail, setDetail] = useState<PurchaseDetail | null>(null)
  const [cancelReason, setCancelReason] = useState('')

  const [supplierId, setSupplierId] = useState('')
  const [supplierName, setSupplierName] = useState('')
  const [billNo, setBillNo] = useState('')
  const [purchaseDate, setPurchaseDate] = useState(todayISO())
  const [paidAmount, setPaidAmount] = useState('0')
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<PLine[]>([])
  const [productPick, setProductPick] = useState('')

  const load = async () => {
    try {
      const [pu, s, pr] = await Promise.all([
        call('purchases:list', search),
        call('suppliers:list', '', false),
        call('products:list', '', false)
      ])
      setRows(pu); setSuppliers(s); setProducts(pr)
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }
  useEffect(() => { load() }, [search])

  const addProduct = (pidStr: string) => {
    const p = products.find((x) => x.id === Number(pidStr))
    if (!p) return
    setLines((prev) => [...prev, {
      key: String(Math.random()), productId: p.id, productName: p.name, unitName: p.baseUnit,
      factorToBase: 1, quantity: '1', cost: (p.purchasePricePaise / 100).toFixed(2), gstRateBp: p.gstRateBp
    }])
    setProductPick('')
  }

  const totalPaise = lines.reduce((sum, l) => {
    const sub = Math.round((Number(l.quantity) || 0) * safeRupeesToPaise(l.cost))
    return sum + sub + taxFor(sub, l.gstRateBp)
  }, 0)

  const save = async () => {
    try {
      await call('purchases:create', {
        supplierId: supplierId ? Number(supplierId) : null,
        supplierName: supplierName.trim() || 'General Supplier',
        supplierBillNo: billNo || null, purchaseDate, notes: notes || null,
        items: lines.map((l) => ({
          productId: l.productId, productName: l.productName, unitName: l.unitName,
          quantity: Number(l.quantity) || 0, factorToBase: l.factorToBase,
          unitCostPaise: safeRupeesToPaise(l.cost), gstRateBp: l.gstRateBp
        })),
        paymentAmountPaise: safeRupeesToPaise(paidAmount),
        paymentMethod: payMethod
      })
      setOpenNew(false); setLines([]); setBillNo(''); setPaidAmount('0'); setNotes('')
      setMsg({ ok: true, text: 'Purchase recorded and stock updated.' })
      await load()
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  const doCancel = async () => {
    if (!detail) return
    try {
      const updated = await call('purchases:cancel', detail.id, cancelReason)
      setDetail(updated); setCancelReason('')
      setMsg({ ok: true, text: 'Purchase cancelled and stock reversed.' })
      await load()
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  return (
    <>
      <PageHeader
        title="Purchases"
        subtitle="Record supplier bills and add stock"
        actions={<button className="btn btn-primary" onClick={() => setOpenNew(true)}><Icon name="plus" /> Record Purchase</button>}
      />
      <div className="space-y-4 p-6">
        {msg && <div className={`rounded border px-3 py-2 text-sm ${msg.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`}>{msg.text}</div>}
        <input className="input max-w-sm" placeholder="Search supplier or bill number…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Date</th><th className="th">Supplier</th><th className="th">Bill No</th>
                <th className="th text-right">Total</th><th className="th text-right">Paid</th>
                <th className="th">Payment</th><th className="th">Status</th><th className="th text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.status === 'cancelled' ? 'opacity-50 line-through' : ''}>
                  <td className="td text-slate-600">{r.purchaseDate}</td>
                  <td className="td font-medium text-navy-900">{r.supplierName}</td>
                  <td className="td text-slate-600">{r.supplierBillNo || `#${r.id}`}</td>
                  <td className="td text-right font-medium">{formatINR(r.totalPaise)}</td>
                  <td className="td text-right">{formatINR(r.amountPaidPaise)}</td>
                  <td className="td capitalize">{r.paymentStatus}</td>
                  <td className="td capitalize">{r.status}</td>
                  <td className="td text-right"><button className="btn px-2 py-1 text-xs" onClick={async () => setDetail(await call('purchases:get', r.id))}>View</button></td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td className="td py-8 text-center text-slate-500" colSpan={8}>No purchases recorded yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {openNew && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="panel max-h-[90vh] w-full max-w-3xl overflow-y-auto p-5 space-y-4">
            <h2 className="text-base font-semibold text-navy-900">Record Supplier Purchase</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div>
                <label className="label">Saved supplier</label>
                <select className="input" value={supplierId} onChange={(e) => {
                  setSupplierId(e.target.value)
                  const s = suppliers.find((x) => x.id === Number(e.target.value))
                  if (s) setSupplierName(s.name)
                }}>
                  <option value="">Other / manual</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div><label className="label">Supplier name *</label><input className="input" value={supplierName} onChange={(e) => setSupplierName(e.target.value)} /></div>
              <div><label className="label">Bill number</label><input className="input" value={billNo} onChange={(e) => setBillNo(e.target.value)} /></div>
              <div><label className="label">Date</label><input className="input" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} /></div>
            </div>

            <div className="flex gap-2">
              <select className="input max-w-sm" value={productPick} onChange={(e) => addProduct(e.target.value)}>
                <option value="">+ Select product to add…</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name} (current: {p.stockQty} {p.baseUnit})</option>)}
              </select>
            </div>

            <table className="w-full text-sm">
              <thead><tr><th className="th">Product</th><th className="th w-24">Qty</th><th className="th w-28">Unit</th><th className="th w-28 text-right">Cost (₹)</th><th className="th w-24">GST</th><th className="th w-10"></th></tr></thead>
              <tbody>
                {lines.map((l, idx) => (
                  <tr key={l.key}>
                    <td className="td">{l.productName}</td>
                    <td className="td"><input className="input py-1 text-right" inputMode="decimal" value={l.quantity} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, quantity: e.target.value }; setLines(n) }} /></td>
                    <td className="td"><input className="input py-1" value={l.unitName} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, unitName: e.target.value }; setLines(n) }} /></td>
                    <td className="td"><input className="input py-1 text-right" inputMode="decimal" value={l.cost} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, cost: e.target.value }; setLines(n) }} /></td>
                    <td className="td">
                      <select className="input py-1" value={l.gstRateBp} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, gstRateBp: Number(e.target.value) }; setLines(n) }}>
                        {GST_RATES_BP.map((bp) => <option key={bp} value={bp}>{bp / 100}%</option>)}
                      </select>
                    </td>
                    <td className="td"><button className="text-red-600" onClick={() => setLines(lines.filter((_, i) => i !== idx))}>×</button></td>
                  </tr>
                ))}
                {lines.length === 0 && <tr><td className="td py-4 text-center text-slate-400" colSpan={6}>Add products above.</td></tr>}
              </tbody>
            </table>

            <div className="grid grid-cols-3 gap-3">
              <div><label className="label">Paid now (₹)</label><input className="input" inputMode="decimal" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} /></div>
              <div>
                <label className="label">Method</label>
                <select className="input" value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
                  <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option><option value="cheque">Cheque</option><option value="other">Other</option>
                </select>
              </div>
              <div><label className="label">Total</label><div className="mt-2 text-lg font-semibold text-navy-900">{formatINR(totalPaise)}</div></div>
            </div>
            <div><label className="label">Notes</label><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setOpenNew(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={save}>Save Purchase</button>
            </div>
          </div>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="panel max-h-[85vh] w-full max-w-2xl overflow-y-auto p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold text-navy-900">Purchase #{detail.id} · {detail.supplierName}</h2>
                <div className="text-xs text-slate-500">{detail.purchaseDate} · Bill: {detail.supplierBillNo || '—'} · {detail.status}</div>
              </div>
              <button className="btn px-2 py-1 text-xs" onClick={() => setDetail(null)}>Close</button>
            </div>
            <table className="w-full text-sm">
              <thead><tr><th className="th">Product</th><th className="th text-right">Qty</th><th className="th text-right">Cost</th><th className="th text-right">Total</th></tr></thead>
              <tbody>
                {detail.items.map((it) => (
                  <tr key={it.id}><td className="td">{it.productName}</td><td className="td text-right">{it.quantity} {it.unitName}</td><td className="td text-right">{formatINR(it.unitCostPaise)}</td><td className="td text-right font-medium">{formatINR(it.lineTotalPaise)}</td></tr>
                ))}
              </tbody>
            </table>
            <div className="text-right text-sm font-semibold">Total: {formatINR(detail.totalPaise)} · Paid: {formatINR(detail.amountPaidPaise)}</div>
            {detail.status === 'final' && (
              <div className="flex gap-2 border-t border-slate-200 pt-3">
                <input className="input" placeholder="Cancellation reason…" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
                <button className="btn border-red-300 text-red-700" onClick={doCancel}>Cancel Purchase</button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
