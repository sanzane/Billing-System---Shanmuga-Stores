import { useEffect, useMemo, useState } from 'react'
import { formatINR, splitGst } from '@shared/money'
import type { InvoiceDetail, PaymentMethod, PrinterInfo, Product, SettingsMap, TaxMode } from '@shared/ipc'
import PageHeader from '@/components/PageHeader'
import { call, errorMessage } from '@/lib/api'
import { GST_RATES_BP, safeRupeesToPaise, todayISO } from '@/lib/format'

interface Line {
  key: string
  productId: number | null
  productName: string
  sku: string
  hsnCode: string
  unitName: string
  factorToBase: number
  quantity: string
  rate: string
  discount: string
  gstRateBp: number
}

const newBlankLine = (): Line => ({
  key: String(Math.random()), productId: null, productName: '', sku: '', hsnCode: '',
  unitName: 'piece', factorToBase: 1, quantity: '1', rate: '0', discount: '0', gstRateBp: 0
})

export default function Billing() {
  const [products, setProducts] = useState<Product[]>([])
  const [settings, setSettings] = useState<SettingsMap>({})
  const [printers, setPrinters] = useState<PrinterInfo[]>([])
  const [selectedPrinter, setSelectedPrinter] = useState('')

  const [invoiceDate, setInvoiceDate] = useState(todayISO())
  const [customerPhone, setCustomerPhone] = useState('')
  const [priceTier, setPriceTier] = useState<'retail' | 'wholesale'>('retail')
  const [taxMode, setTaxMode] = useState<TaxMode>('cgst_sgst')
  const [billDiscount, setBillDiscount] = useState('0')
  const [notes, setNotes] = useState('')
  const [productSearch, setProductSearch] = useState('')
  const [lines, setLines] = useState<Line[]>([])

  const [paymentMode, setPaymentMode] = useState<'full' | 'partial' | 'credit'>('full')
  const [paidAmount, setPaidAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [paymentRef, setPaymentRef] = useState('')

  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [savedInvoice, setSavedInvoice] = useState<InvoiceDetail | null>(null)

  useEffect(() => {
    Promise.all([
      call('products:list', '', false),
      call('settings:get'),
      call('printers:list')
    ]).then(([p, s, pr]) => {
      setProducts(p); setSettings(s); setPrinters(pr)
      if (s.gst_enabled === '0') setTaxMode('none')
      const def = pr.find((x) => x.isDefault)
      if (def) setSelectedPrinter(def.name)
    }).catch((e) => setMsg({ ok: false, text: errorMessage(e) }))
  }, [])

  const addProduct = (p: Product) => {
    const defUnit = p.units.find((u) => u.isDefaultSale)
    const unitName = defUnit ? defUnit.unitName : p.baseUnit
    const factor = defUnit ? defUnit.factorToBase : 1
    const baseRate = priceTier === 'wholesale' ? p.wholesalePricePaise : p.retailPricePaise
    const unitRate = defUnit
      ? (priceTier === 'wholesale' ? defUnit.wholesalePricePaise : defUnit.retailPricePaise) ?? Math.round(baseRate * factor)
      : baseRate
    setLines((prev) => [...prev, {
      key: String(Math.random()),
      productId: p.id, productName: p.name, sku: p.sku ?? '', hsnCode: p.hsnCode ?? '',
      unitName, factorToBase: factor, quantity: '1',
      rate: (unitRate / 100).toFixed(2), discount: '0', gstRateBp: p.gstRateBp
    }])
    setProductSearch('')
  }

  const changeLineUnit = (idx: number, unitName: string) => {
    const line = lines[idx]
    const p = products.find((x) => x.id === line.productId)
    if (!p) return
    const next = [...lines]
    if (unitName === p.baseUnit) {
      const baseRate = priceTier === 'wholesale' ? p.wholesalePricePaise : p.retailPricePaise
      next[idx] = { ...line, unitName, factorToBase: 1, rate: (baseRate / 100).toFixed(2) }
    } else {
      const u = p.units.find((x) => x.unitName === unitName)
      if (!u) return
      const baseRate = priceTier === 'wholesale' ? p.wholesalePricePaise : p.retailPricePaise
      const rate = (priceTier === 'wholesale' ? u.wholesalePricePaise : u.retailPricePaise) ?? Math.round(baseRate * u.factorToBase)
      next[idx] = { ...line, unitName, factorToBase: u.factorToBase, rate: (rate / 100).toFixed(2) }
    }
    setLines(next)
  }

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase()
    if (!q) return []
    return products.filter((p) =>
      p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q) || (p.hsnCode ?? '').toLowerCase().includes(q)
    ).slice(0, 8)
  }, [productSearch, products])

  const totals = useMemo(() => {
    const effectiveMode: TaxMode = settings.gst_enabled === '0' ? 'none' : taxMode
    let subtotal = 0
    let lineDisc = 0
    const raw = lines.map((l) => {
      const qty = Math.max(0, Number(l.quantity) || 0)
      const rate = Math.max(0, safeRupeesToPaise(l.rate))
      const gross = Math.round(qty * rate)
      const disc = Math.min(gross, Math.max(0, safeRupeesToPaise(l.discount)))
      subtotal += gross
      lineDisc += disc
      return { gross, disc, gstRateBp: effectiveMode === 'none' ? 0 : l.gstRateBp }
    })
    const bDisc = Math.max(0, safeRupeesToPaise(billDiscount))
    const afterLine = subtotal - lineDisc
    let rem = Math.min(bDisc, afterLine)
    let taxable = 0, cgst = 0, sgst = 0, igst = 0
    const lineTotals = raw.map((r, idx) => {
      const net = r.gross - r.disc
      let share = 0
      if (rem > 0 && afterLine > 0) {
        share = idx === raw.length - 1 ? rem : Math.min(rem, Math.round((net / afterLine) * Math.min(bDisc, afterLine)))
        rem -= share
      }
      const tx = Math.max(0, net - share)
      const sp = splitGst(tx, r.gstRateBp, effectiveMode)
      taxable += tx; cgst += sp.cgst; sgst += sp.sgst; igst += sp.igst
      return tx + sp.cgst + sp.sgst + sp.igst
    })
    const exact = taxable + cgst + sgst + igst
    const grandTotal = Math.round(exact / 100) * 100
    const roundOff = grandTotal - exact
    return { subtotal, discount: Math.min(subtotal, lineDisc + bDisc), taxable, cgst, sgst, igst, roundOff, grandTotal, lineTotals }
  }, [lines, billDiscount, taxMode, settings.gst_enabled])

  const effectivePaid = paymentMode === 'full' ? totals.grandTotal : paymentMode === 'credit' ? 0 : Math.min(totals.grandTotal, safeRupeesToPaise(paidAmount))

  const saveBill = async () => {
    setMsg(null)
    if (lines.length === 0) { setMsg({ ok: false, text: 'Add at least one item before saving.' }); return }
    setSaving(true)
    try {
      const inv = await call('invoices:create', {
        invoiceDate,
        customerId: null,
        customerName: customerPhone.trim() || '-',
        customerPhone: customerPhone.trim() || null,
        customerAddress: null,
        customerGstin: null,
        customerStateCode: null,
        taxMode: settings.gst_enabled === '0' ? 'none' : taxMode,
        discountPaise: safeRupeesToPaise(billDiscount),
        notes: notes || null,
        items: lines.map((l) => ({
          productId: l.productId, productName: l.productName, sku: l.sku || null, hsnCode: l.hsnCode || null,
          unitName: l.unitName, quantity: Number(l.quantity) || 0, factorToBase: l.factorToBase,
          unitPricePaise: safeRupeesToPaise(l.rate), discountPaise: safeRupeesToPaise(l.discount), gstRateBp: l.gstRateBp
        })),
        paymentAmountPaise: effectivePaid,
        paymentMethod, paymentReference: paymentRef || null
      })
      setSavedInvoice(inv)
      setMsg({ ok: true, text: `Invoice ${inv.invoiceNo} saved.` })
      setProducts(await call('products:list', '', false))
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
    finally { setSaving(false) }
  }

  const resetForm = () => {
    setSavedInvoice(null); setCustomerPhone(''); setLines([]); setBillDiscount('0'); setNotes(''); setPaidAmount(''); setPaymentRef(''); setMsg(null)
    setInvoiceDate(todayISO())
  }

  const printSaved = async () => {
    if (!savedInvoice) return
    try {
      await call('invoice:print', savedInvoice.id, {
        printerName: selectedPrinter || undefined,
        copies: Number(settings.default_copies) || 1,
        scalePercent: Number(settings.print_scale_percent) || 100,
        marginsMm: {
          top: Number(settings.margin_top_mm) || 10, right: Number(settings.margin_right_mm) || 10,
          bottom: Number(settings.margin_bottom_mm) || 10, left: Number(settings.margin_left_mm) || 10
        },
        silent: false
      })
      setMsg({ ok: true, text: 'Sent to printer and PDF copy saved.' })
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  return (
    <>
      <PageHeader
        title="New Billing"
        subtitle={savedInvoice ? `Saved · ${savedInvoice.invoiceNo}` : 'Create and save a customer invoice'}
        actions={savedInvoice ? <button className="btn btn-primary" onClick={resetForm}>+ New Bill</button> : undefined}
      />
      <div className="space-y-4 p-6">
        {msg && <div className={`rounded border px-3 py-2 text-sm ${msg.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`}>{msg.text}</div>}

        {savedInvoice && (
          <div className="panel flex flex-wrap items-center justify-between gap-3 border-green-300 bg-green-50/50 p-4">
            <div>
              <div className="font-semibold text-navy-900">Invoice {savedInvoice.invoiceNo} · {formatINR(savedInvoice.grandTotalPaise)}</div>
              <div className="text-xs text-slate-600">Paid: {formatINR(savedInvoice.amountPaidPaise)} · Balance: {formatINR(savedInvoice.grandTotalPaise - savedInvoice.amountPaidPaise)}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {printers.length > 0 && (
                <select className="input w-auto text-xs" value={selectedPrinter} onChange={(e) => setSelectedPrinter(e.target.value)}>
                  <option value="">System default printer</option>
                  {printers.map((p) => <option key={p.name} value={p.name}>{p.displayName}</option>)}
                </select>
              )}
              <button className="btn" onClick={() => call('invoice:preview', savedInvoice.id).catch((e) => setMsg({ ok: false, text: errorMessage(e) }))}>Preview PDF</button>
              <button className="btn" onClick={() => call('invoice:save-pdf', savedInvoice.id).then((r) => setMsg({ ok: true, text: `PDF saved: ${r.pdfPath}` })).catch((e) => setMsg({ ok: false, text: errorMessage(e) }))}>Save PDF</button>
              <button className="btn btn-primary" onClick={printSaved}>Print A4</button>
            </div>
          </div>
        )}

        <div className="panel grid grid-cols-1 gap-3 p-4 md:grid-cols-4">
          <div><label className="label">Phone</label><input className="input" inputMode="tel" placeholder="Customer phone number" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} /></div>
          <div><label className="label">Bill date</label><input className="input" type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} /></div>
          <div>
            <label className="label">Price tier</label>
            <select className="input" value={priceTier} onChange={(e) => setPriceTier(e.target.value as 'retail' | 'wholesale')}>
              <option value="retail">Retail</option>
              <option value="wholesale">Wholesale</option>
            </select>
          </div>
          <div>
            <label className="label">Tax mode</label>
            <select className="input" disabled={settings.gst_enabled === '0'} value={settings.gst_enabled === '0' ? 'none' : taxMode} onChange={(e) => setTaxMode(e.target.value as TaxMode)}>
              <option value="cgst_sgst">CGST + SGST (intra-state)</option>
              <option value="igst">IGST (inter-state)</option>
              <option value="none">No GST (Bill of Supply)</option>
            </select>
          </div>
        </div>

        <div className="panel p-4">
          <div className="mb-3 flex flex-wrap items-start gap-2">
            <div className="relative flex-1 min-w-[240px]">
              <input className="input" placeholder="Search product to add (name, SKU, HSN)…" value={productSearch} onChange={(e) => setProductSearch(e.target.value)} />
              {filteredProducts.length > 0 && (
                <div className="absolute z-20 mt-1 w-full rounded border border-slate-200 bg-white shadow-lg">
                  {filteredProducts.map((p) => (
                    <button key={p.id} type="button" className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => addProduct(p)}>
                      <span><b>{p.name}</b> <span className="text-xs text-slate-400">Stock: {p.stockQty} {p.baseUnit}</span></span>
                      <span className="font-medium">{formatINR(priceTier === 'wholesale' ? p.wholesalePricePaise : p.retailPricePaise)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button className="btn" type="button" onClick={() => setLines((prev) => [...prev, newBlankLine()])}>+ Custom item</button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="th">#</th><th className="th">Item</th><th className="th w-24">Qty</th>
                  <th className="th w-28">Unit</th><th className="th w-28 text-right">Rate (₹)</th>
                  <th className="th w-24 text-right">Disc (₹)</th><th className="th w-24 text-right">GST</th>
                  <th className="th w-28 text-right">Amount</th><th className="th w-10"></th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => {
                  const prod = products.find((p) => p.id === l.productId)
                  const unitOpts = prod ? [prod.baseUnit, ...prod.units.map((u) => u.unitName)] : [l.unitName]
                  return (
                    <tr key={l.key}>
                      <td className="td text-slate-400">{idx + 1}</td>
                      <td className="td">
                        <input className="input py-1" value={l.productName} onChange={(e) => {
                          const n = [...lines]; n[idx] = { ...l, productName: e.target.value }; setLines(n)
                        }} />
                      </td>
                      <td className="td">
                        <input className="input py-1 text-right" inputMode="decimal" value={l.quantity} onChange={(e) => {
                          const n = [...lines]; n[idx] = { ...l, quantity: e.target.value }; setLines(n)
                        }} />
                      </td>
                      <td className="td">
                        {prod && unitOpts.length > 1 ? (
                          <select className="input py-1" value={l.unitName} onChange={(e) => changeLineUnit(idx, e.target.value)}>
                            {unitOpts.map((u) => <option key={u} value={u}>{u}</option>)}
                          </select>
                        ) : (
                          <input className="input py-1" value={l.unitName} onChange={(e) => {
                            const n = [...lines]; n[idx] = { ...l, unitName: e.target.value }; setLines(n)
                          }} />
                        )}
                      </td>
                      <td className="td">
                        <input className="input py-1 text-right" inputMode="decimal" value={l.rate} onChange={(e) => {
                          const n = [...lines]; n[idx] = { ...l, rate: e.target.value }; setLines(n)
                        }} />
                      </td>
                      <td className="td">
                        <input className="input py-1 text-right" inputMode="decimal" value={l.discount} onChange={(e) => {
                          const n = [...lines]; n[idx] = { ...l, discount: e.target.value }; setLines(n)
                        }} />
                      </td>
                      <td className="td">
                        <select className="input py-1" disabled={taxMode === 'none'} value={l.gstRateBp} onChange={(e) => {
                          const n = [...lines]; n[idx] = { ...l, gstRateBp: Number(e.target.value) }; setLines(n)
                        }}>
                          {GST_RATES_BP.map((bp) => <option key={bp} value={bp}>{bp / 100}%</option>)}
                        </select>
                      </td>
                      <td className="td text-right font-medium">{formatINR(totals.lineTotals[idx] ?? 0)}</td>
                      <td className="td text-center">
                        <button className="text-red-600 hover:text-red-800" type="button" onClick={() => setLines(lines.filter((_, i) => i !== idx))}>×</button>
                      </td>
                    </tr>
                  )
                })}
                {lines.length === 0 && <tr><td className="td py-8 text-center text-slate-400" colSpan={9}>Search for a product above or add a custom item.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="panel space-y-3 p-4">
            <h2 className="text-sm font-semibold text-navy-900">Payment</h2>
            <div className="flex gap-2">
              {(['full', 'partial', 'credit'] as const).map((m) => (
                <button key={m} type="button" className={`btn capitalize ${paymentMode === m ? 'btn-primary' : ''}`} onClick={() => setPaymentMode(m)}>
                  {m === 'full' ? 'Paid in full' : m === 'partial' ? 'Partial' : 'Credit / Unpaid'}
                </button>
              ))}
            </div>
            {paymentMode === 'partial' && (
              <div><label className="label">Amount paid now (₹)</label><input className="input" inputMode="decimal" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} /></div>
            )}
            {paymentMode !== 'credit' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Method</label>
                  <select className="input" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
                    <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank transfer</option>
                    <option value="cheque">Cheque</option><option value="other">Other</option>
                  </select>
                </div>
                <div><label className="label">Reference (optional)</label><input className="input" value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} /></div>
              </div>
            )}
            <div><label className="label">Extra bill discount (₹)</label><input className="input" inputMode="decimal" value={billDiscount} onChange={(e) => setBillDiscount(e.target.value)} /></div>
            <div><label className="label">Invoice notes</label><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          </div>

          <div className="panel flex flex-col justify-between p-4">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between"><span>Subtotal</span><span>{formatINR(totals.subtotal)}</span></div>
              <div className="flex justify-between text-slate-600"><span>Discount</span><span>-{formatINR(totals.discount)}</span></div>
              <div className="flex justify-between"><span>Taxable value</span><span>{formatINR(totals.taxable)}</span></div>
              {taxMode === 'cgst_sgst' && settings.gst_enabled !== '0' && (
                <>
                  <div className="flex justify-between text-slate-600"><span>CGST</span><span>{formatINR(totals.cgst)}</span></div>
                  <div className="flex justify-between text-slate-600"><span>SGST</span><span>{formatINR(totals.sgst)}</span></div>
                </>
              )}
              {taxMode === 'igst' && settings.gst_enabled !== '0' && (
                <div className="flex justify-between text-slate-600"><span>IGST</span><span>{formatINR(totals.igst)}</span></div>
              )}
              <div className="flex justify-between text-slate-500"><span>Round off</span><span>{formatINR(totals.roundOff)}</span></div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-lg font-semibold text-navy-900">
                <span>Grand total</span><span>{formatINR(totals.grandTotal)}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-500">
                <span>Paid now: {formatINR(effectivePaid)}</span>
                <span>Balance: {formatINR(totals.grandTotal - effectivePaid)}</span>
              </div>
            </div>
            <button className="btn btn-primary btn-lg mt-4 w-full" disabled={saving || !!savedInvoice} onClick={saveBill}>
              {saving ? 'Saving…' : savedInvoice ? `Saved as ${savedInvoice.invoiceNo}` : 'Save Invoice'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
