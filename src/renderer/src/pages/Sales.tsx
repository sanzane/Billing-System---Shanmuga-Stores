import { useEffect, useState } from 'react'
import { formatINR } from '@shared/money'
import type { InvoiceDetail, InvoiceSummary, PaymentMethod, PrinterInfo, SettingsMap } from '@shared/ipc'
import PageHeader from '@/components/PageHeader'
import { call, errorMessage } from '@/lib/api'
import { safeRupeesToPaise, todayISO } from '@/lib/format'

export default function Sales() {
  const [rows, setRows] = useState<InvoiceSummary[]>([])
  const [search, setSearch] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [status, setStatus] = useState<'all' | 'final' | 'cancelled'>('all')
  const [paymentStatus, setPaymentStatus] = useState<'all' | 'unpaid' | 'partial' | 'paid'>('all')
  const [detail, setDetail] = useState<InvoiceDetail | null>(null)
  const [settings, setSettings] = useState<SettingsMap>({})
  const [printers, setPrinters] = useState<PrinterInfo[]>([])
  const [printer, setPrinter] = useState('')
  const [cancelReason, setCancelReason] = useState('')
  const [payAmount, setPayAmount] = useState('')
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = async () => {
    try {
      setRows(await call('invoices:list', { search, fromDate: fromDate || undefined, toDate: toDate || undefined, status, paymentStatus }))
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  useEffect(() => { load() }, [search, fromDate, toDate, status, paymentStatus])
  useEffect(() => {
    Promise.all([call('settings:get'), call('printers:list')]).then(([s, pr]) => {
      setSettings(s); setPrinters(pr)
      const def = pr.find((p) => p.isDefault)
      if (def) setPrinter(def.name)
    }).catch(() => {})
  }, [])

  const openDetail = async (id: number) => {
    const d = await call('invoices:get', id)
    setDetail(d)
    setCancelReason('')
    setPayAmount(((d.grandTotalPaise - d.amountPaidPaise) / 100).toFixed(2))
  }

  const doCancel = async () => {
    if (!detail) return
    try {
      const updated = await call('invoices:cancel', detail.id, cancelReason)
      setDetail(updated); setCancelReason('')
      setMsg({ ok: true, text: `Invoice ${updated.invoiceNo} cancelled and stock returned.` })
      await load()
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  const doPay = async () => {
    if (!detail) return
    try {
      await call('payments:create', {
        direction: 'in', customerId: detail.customerId, invoiceId: detail.id,
        method: payMethod, amountPaise: safeRupeesToPaise(payAmount), paymentDate: todayISO()
      })
      await openDetail(detail.id)
      await load()
      setMsg({ ok: true, text: 'Payment recorded.' })
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  const doPrint = async (id: number) => {
    try {
      await call('invoice:print', id, {
        printerName: printer || undefined,
        copies: Number(settings.default_copies) || 1,
        scalePercent: Number(settings.print_scale_percent) || 100,
        marginsMm: {
          top: Number(settings.margin_top_mm) || 10, right: Number(settings.margin_right_mm) || 10,
          bottom: Number(settings.margin_bottom_mm) || 10, left: Number(settings.margin_left_mm) || 10
        },
        silent: false
      })
      setMsg({ ok: true, text: 'Sent to printer.' })
      await openDetail(id); await load()
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  const totalFinal = rows.filter((r) => r.status === 'final').reduce((a, b) => a + b.grandTotalPaise, 0)

  return (
    <>
      <PageHeader title="Sales History" subtitle={`${rows.length} invoice${rows.length === 1 ? '' : 's'} · Total ${formatINR(totalFinal)}`} />
      <div className="space-y-4 p-6">
        {msg && <div className={`rounded border px-3 py-2 text-sm ${msg.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`}>{msg.text}</div>}
        <div className="flex flex-wrap gap-2">
          <input className="input max-w-xs" placeholder="Search invoice no or customer…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <input className="input w-auto" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          <input className="input w-auto" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value as 'all' | 'final' | 'cancelled')}>
            <option value="all">All status</option><option value="final">Final</option><option value="cancelled">Cancelled</option>
          </select>
          <select className="input w-auto" value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value as 'all' | 'unpaid' | 'partial' | 'paid')}>
            <option value="all">All payments</option><option value="paid">Paid</option><option value="partial">Partial</option><option value="unpaid">Unpaid</option>
          </select>
        </div>

        <div className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Invoice</th><th className="th">Date</th><th className="th">Customer</th>
                <th className="th text-right">Total</th><th className="th text-right">Paid</th>
                <th className="th">Payment</th><th className="th">Status</th><th className="th text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.status === 'cancelled' ? 'opacity-50 line-through' : ''}>
                  <td className="td font-medium text-navy-900">{r.invoiceNo}</td>
                  <td className="td text-slate-600">{r.invoiceDate}</td>
                  <td className="td">{r.customerName}</td>
                  <td className="td text-right font-medium">{formatINR(r.grandTotalPaise)}</td>
                  <td className="td text-right">{formatINR(r.amountPaidPaise)}</td>
                  <td className="td capitalize">{r.paymentStatus}</td>
                  <td className="td capitalize">{r.status}</td>
                  <td className="td text-right"><button className="btn px-2 py-1 text-xs" onClick={() => openDetail(r.id)}>View</button></td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td className="td py-8 text-center text-slate-500" colSpan={8}>No invoices found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="panel max-h-[90vh] w-full max-w-3xl overflow-y-auto p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-semibold text-navy-900">{detail.invoiceNo} · {detail.status.toUpperCase()}</h2>
                <div className="text-xs text-slate-500">{detail.invoiceDate} · {detail.customerName} {detail.customerPhone ? `· ${detail.customerPhone}` : ''}</div>
              </div>
              <button className="btn px-2 py-1 text-xs" onClick={() => setDetail(null)}>Close</button>
            </div>

            {detail.status === 'final' && (
              <div className="flex flex-wrap items-center gap-2">
                {printers.length > 0 && (
                  <select className="input w-auto text-xs" value={printer} onChange={(e) => setPrinter(e.target.value)}>
                    <option value="">System default printer</option>
                    {printers.map((p) => <option key={p.name} value={p.name}>{p.displayName}</option>)}
                  </select>
                )}
                <button className="btn text-xs" onClick={() => call('invoice:preview', detail.id).catch((e) => setMsg({ ok: false, text: errorMessage(e) }))}>Preview PDF</button>
                <button className="btn text-xs" onClick={() => call('invoice:save-pdf', detail.id).then((r) => setMsg({ ok: true, text: `Saved: ${r.pdfPath}` })).catch((e) => setMsg({ ok: false, text: errorMessage(e) }))}>Save PDF</button>
                <button className="btn btn-primary text-xs" onClick={() => doPrint(detail.id)}>Print A4 ({detail.printCount}x)</button>
              </div>
            )}

            <table className="w-full text-sm">
              <thead><tr><th className="th">#</th><th className="th">Item</th><th className="th text-right">Qty</th><th className="th text-right">Rate</th><th className="th text-right">GST</th><th className="th text-right">Total</th></tr></thead>
              <tbody>
                {detail.items.map((it) => (
                  <tr key={it.id}>
                    <td className="td">{it.lineNo}</td>
                    <td className="td">{it.productName} {it.hsnCode ? <span className="text-xs text-slate-400">({it.hsnCode})</span> : ''}</td>
                    <td className="td text-right">{it.quantity} {it.unitName}</td>
                    <td className="td text-right">{formatINR(it.unitPricePaise)}</td>
                    <td className="td text-right">{it.gstRateBp / 100}%</td>
                    <td className="td text-right font-medium">{formatINR(it.lineTotalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex justify-end">
              <div className="w-64 space-y-1 text-sm">
                <div className="flex justify-between"><span>Subtotal</span><span>{formatINR(detail.subtotalPaise)}</span></div>
                <div className="flex justify-between"><span>Discount</span><span>-{formatINR(detail.discountPaise)}</span></div>
                <div className="flex justify-between"><span>Taxable</span><span>{formatINR(detail.taxablePaise)}</span></div>
                {detail.cgstPaise > 0 && <div className="flex justify-between"><span>CGST</span><span>{formatINR(detail.cgstPaise)}</span></div>}
                {detail.sgstPaise > 0 && <div className="flex justify-between"><span>SGST</span><span>{formatINR(detail.sgstPaise)}</span></div>}
                {detail.igstPaise > 0 && <div className="flex justify-between"><span>IGST</span><span>{formatINR(detail.igstPaise)}</span></div>}
                <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold"><span>Grand total</span><span>{formatINR(detail.grandTotalPaise)}</span></div>
                <div className="flex justify-between text-green-700"><span>Paid</span><span>{formatINR(detail.amountPaidPaise)}</span></div>
                <div className="flex justify-between font-semibold text-amber-700"><span>Balance</span><span>{formatINR(detail.grandTotalPaise - detail.amountPaidPaise)}</span></div>
              </div>
            </div>

            {detail.status === 'final' && detail.grandTotalPaise > detail.amountPaidPaise && (
              <div className="rounded border border-slate-200 bg-surface p-3">
                <div className="mb-2 text-xs font-semibold uppercase text-slate-500">Record Payment</div>
                <div className="flex flex-wrap gap-2">
                  <input className="input w-36" inputMode="decimal" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                  <select className="input w-auto" value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
                    <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option><option value="cheque">Cheque</option><option value="other">Other</option>
                  </select>
                  <button className="btn btn-primary" onClick={doPay}>Receive Payment</button>
                </div>
              </div>
            )}

            {detail.status === 'final' && (
              <div className="rounded border border-red-200 bg-red-50/50 p-3">
                <div className="mb-2 text-xs font-semibold uppercase text-red-700">Cancel Invoice (returns stock)</div>
                <div className="flex gap-2">
                  <input className="input" placeholder="Reason for cancellation…" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
                  <button className="btn border-red-300 text-red-700 hover:bg-red-100" onClick={doCancel}>Cancel Invoice</button>
                </div>
              </div>
            )}

            {detail.notes && <div className="text-xs text-slate-600 whitespace-pre-wrap"><b>Notes:</b> {detail.notes}</div>}
          </div>
        </div>
      )}
    </>
  )
}
