import { useEffect, useState } from 'react'
import { formatINR } from '@shared/money'
import type { Category, Product, ProductUnit, StockMovement, Supplier } from '@shared/ipc'
import PageHeader from '@/components/PageHeader'
import { Icon } from '@/components/Icons'
import { call, errorMessage } from '@/lib/api'
import { BASE_UNITS, GST_RATES_BP, paiseInputValue, safeRupeesToPaise } from '@/lib/format'

interface FormState {
  id?: number
  name: string
  sku: string
  categoryId: string
  supplierId: string
  baseUnit: string
  purchase: string
  retail: string
  wholesale: string
  gstRateBp: number
  hsnCode: string
  minStock: string
  openingStock: string
  notes: string
  isActive: boolean
  units: { unitName: string; factorToBase: string; retail: string; wholesale: string; isDefaultSale: boolean }[]
}

const emptyForm = (): FormState => ({
  name: '', sku: '', categoryId: '', supplierId: '', baseUnit: 'piece',
  purchase: '0', retail: '0', wholesale: '0', gstRateBp: 0, hsnCode: '',
  minStock: '0', openingStock: '0', notes: '', isActive: true, units: []
})

export default function Products() {
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [form, setForm] = useState<FormState | null>(null)
  const [newCategory, setNewCategory] = useState('')
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null)
  const [adjustQty, setAdjustQty] = useState('')
  const [adjustReason, setAdjustReason] = useState('')
  const [ledgerTarget, setLedgerTarget] = useState<Product | null>(null)
  const [movements, setMovements] = useState<StockMovement[]>([])

  const load = async () => {
    try {
      const [p, c, s] = await Promise.all([
        call('products:list', search, showInactive),
        call('categories:list'),
        call('suppliers:list', '', false)
      ])
      setProducts(p); setCategories(c); setSuppliers(s)
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  useEffect(() => { load() }, [search, showInactive])

  const openEdit = (p: Product) => setForm({
    id: p.id, name: p.name, sku: p.sku ?? '', categoryId: p.categoryId ? String(p.categoryId) : '',
    supplierId: p.supplierId ? String(p.supplierId) : '', baseUnit: p.baseUnit,
    purchase: paiseInputValue(p.purchasePricePaise), retail: paiseInputValue(p.retailPricePaise),
    wholesale: paiseInputValue(p.wholesalePricePaise), gstRateBp: p.gstRateBp,
    hsnCode: p.hsnCode ?? '', minStock: String(p.minStock), openingStock: '0',
    notes: p.notes ?? '', isActive: p.isActive,
    units: p.units.map((u) => ({
      unitName: u.unitName, factorToBase: String(u.factorToBase),
      retail: paiseInputValue(u.retailPricePaise), wholesale: paiseInputValue(u.wholesalePricePaise),
      isDefaultSale: u.isDefaultSale
    }))
  })

  const save = async () => {
    if (!form) return
    try {
      const units: ProductUnit[] = form.units
        .filter((u) => u.unitName.trim() && Number(u.factorToBase) > 0)
        .map((u) => ({
          unitName: u.unitName.trim(),
          factorToBase: Number(u.factorToBase),
          retailPricePaise: u.retail.trim() ? safeRupeesToPaise(u.retail) : null,
          wholesalePricePaise: u.wholesale.trim() ? safeRupeesToPaise(u.wholesale) : null,
          isDefaultSale: u.isDefaultSale
        }))
      await call('products:save', {
        id: form.id, name: form.name, sku: form.sku || null,
        categoryId: form.categoryId ? Number(form.categoryId) : null,
        supplierId: form.supplierId ? Number(form.supplierId) : null,
        baseUnit: form.baseUnit,
        purchasePricePaise: safeRupeesToPaise(form.purchase),
        retailPricePaise: safeRupeesToPaise(form.retail),
        wholesalePricePaise: safeRupeesToPaise(form.wholesale),
        gstRateBp: form.gstRateBp, hsnCode: form.hsnCode || null,
        minStock: Number(form.minStock) || 0,
        openingStock: form.id ? 0 : Number(form.openingStock) || 0,
        notes: form.notes || null, isActive: form.isActive, units
      })
      setForm(null); setMsg({ ok: true, text: 'Product saved.' }); await load()
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  const addCat = async () => {
    if (!newCategory.trim()) return
    try {
      const c = await call('categories:create', newCategory)
      setNewCategory('')
      setCategories((prev) => prev.some((x) => x.id === c.id) ? prev : [...prev, c])
      if (form) setForm({ ...form, categoryId: String(c.id) })
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  const doAdjust = async () => {
    if (!adjustTarget) return
    try {
      await call('products:adjust-stock', adjustTarget.id, Number(adjustQty), adjustReason)
      setAdjustTarget(null); setAdjustQty(''); setAdjustReason('')
      setMsg({ ok: true, text: 'Stock adjusted.' }); await load()
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  const openLedger = async (p: Product) => {
    setLedgerTarget(p)
    setMovements(await call('products:movements', p.id))
  }

  return (
    <>
      <PageHeader
        title="Products & Inventory"
        subtitle={`${products.length} item${products.length === 1 ? '' : 's'}`}
        actions={<button className="btn btn-primary" onClick={() => setForm(emptyForm())}><Icon name="plus" /> Add Product</button>}
      />
      <div className="space-y-4 p-6">
        {msg && <div className={`rounded border px-3 py-2 text-sm ${msg.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`}>{msg.text}</div>}

        <div className="flex flex-wrap items-center gap-3">
          <input className="input max-w-sm" placeholder="Search by name, SKU, HSN or category…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive
          </label>
        </div>

        <div className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Product</th><th className="th">Category</th><th className="th">HSN</th>
                <th className="th text-right">Purchase</th><th className="th text-right">Retail</th>
                <th className="th text-right">Wholesale</th><th className="th text-right">GST</th>
                <th className="th text-right">Stock</th><th className="th text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => {
                const low = p.stockQty <= p.minStock
                return (
                  <tr key={p.id} className={!p.isActive ? 'opacity-50' : ''}>
                    <td className="td">
                      <div className="font-medium text-navy-900">{p.name}</div>
                      <div className="text-xs text-slate-400">
                        {p.sku ? `SKU: ${p.sku} · ` : ''}Base: {p.baseUnit}
                        {p.units.length > 0 && ` · Alt: ${p.units.map((u) => `1 ${u.unitName}=${u.factorToBase}`).join(', ')}`}
                      </div>
                    </td>
                    <td className="td text-slate-600">{p.categoryName || '—'}</td>
                    <td className="td text-slate-600">{p.hsnCode || '—'}</td>
                    <td className="td text-right">{formatINR(p.purchasePricePaise)}</td>
                    <td className="td text-right font-medium">{formatINR(p.retailPricePaise)}</td>
                    <td className="td text-right">{formatINR(p.wholesalePricePaise)}</td>
                    <td className="td text-right">{p.gstRateBp / 100}%</td>
                    <td className={`td text-right font-medium ${low ? 'text-amber-700' : ''}`}>
                      {p.stockQty} {p.baseUnit}
                      {low && <div className="text-[11px] font-normal text-amber-600">min {p.minStock}</div>}
                    </td>
                    <td className="td text-right whitespace-nowrap space-x-1">
                      <button className="btn px-2 py-1 text-xs" onClick={() => openEdit(p)}>Edit</button>
                      <button className="btn px-2 py-1 text-xs" onClick={() => { setAdjustTarget(p); setAdjustQty(''); setAdjustReason('') }}>Adjust</button>
                      <button className="btn px-2 py-1 text-xs" onClick={() => openLedger(p)}>Ledger</button>
                    </td>
                  </tr>
                )
              })}
              {products.length === 0 && <tr><td className="td py-8 text-center text-slate-500" colSpan={9}>No products found. Click “Add Product” to get started.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="panel max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5">
            <h2 className="text-base font-semibold text-navy-900">{form.id ? 'Edit Product' : 'Add Product'}</h2>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="col-span-2"><label className="label">Product name *</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div><label className="label">SKU / Code</label><input className="input" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></div>
              <div><label className="label">HSN Code</label><input className="input" value={form.hsnCode} onChange={(e) => setForm({ ...form, hsnCode: e.target.value })} /></div>
              <div>
                <label className="label">Category</label>
                <div className="flex gap-1">
                  <select className="input" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                    <option value="">None</option>
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="mt-1 flex gap-1">
                  <input className="input text-xs" placeholder="New category…" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} />
                  <button className="btn px-2 text-xs" type="button" onClick={addCat}>Add</button>
                </div>
              </div>
              <div>
                <label className="label">Default supplier</label>
                <select className="input" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
                  <option value="">None</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Base unit</label>
                <select className="input" value={form.baseUnit} onChange={(e) => setForm({ ...form, baseUnit: e.target.value })}>
                  {BASE_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
              <div>
                <label className="label">GST rate</label>
                <select className="input" value={form.gstRateBp} onChange={(e) => setForm({ ...form, gstRateBp: Number(e.target.value) })}>
                  {GST_RATES_BP.map((bp) => <option key={bp} value={bp}>{bp / 100}%</option>)}
                </select>
              </div>
              <div><label className="label">Purchase price / {form.baseUnit} (₹)</label><input className="input" inputMode="decimal" value={form.purchase} onChange={(e) => setForm({ ...form, purchase: e.target.value })} /></div>
              <div><label className="label">Retail price / {form.baseUnit} (₹)</label><input className="input" inputMode="decimal" value={form.retail} onChange={(e) => setForm({ ...form, retail: e.target.value })} /></div>
              <div><label className="label">Wholesale price / {form.baseUnit} (₹)</label><input className="input" inputMode="decimal" value={form.wholesale} onChange={(e) => setForm({ ...form, wholesale: e.target.value })} /></div>
              <div><label className="label">Minimum stock ({form.baseUnit})</label><input className="input" inputMode="decimal" value={form.minStock} onChange={(e) => setForm({ ...form, minStock: e.target.value })} /></div>
              {!form.id && (
                <div><label className="label">Opening stock ({form.baseUnit})</label><input className="input" inputMode="decimal" value={form.openingStock} onChange={(e) => setForm({ ...form, openingStock: e.target.value })} /></div>
              )}
              <div className="col-span-2"><label className="label">Notes</label><input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
              <div className="col-span-2 flex items-center gap-2">
                <input id="p-active" type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
                <label htmlFor="p-active" className="text-sm">Active product</label>
              </div>
            </div>

            <div className="mt-4 border-t border-slate-200 pt-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-slate-500">Additional Units (e.g. 1 box = 100 {form.baseUnit})</span>
                <button className="btn px-2 py-1 text-xs" type="button" onClick={() => setForm({ ...form, units: [...form.units, { unitName: 'box', factorToBase: '10', retail: '', wholesale: '', isDefaultSale: false }] })}>+ Add Unit</button>
              </div>
              {form.units.map((u, idx) => (
                <div key={idx} className="mb-2 grid grid-cols-[1fr_1fr_1fr_1fr_auto] items-center gap-2">
                  <input className="input text-xs" placeholder="Unit name" value={u.unitName} onChange={(e) => {
                    const next = [...form.units]; next[idx] = { ...u, unitName: e.target.value }; setForm({ ...form, units: next })
                  }} />
                  <input className="input text-xs" placeholder={`= ? ${form.baseUnit}`} inputMode="decimal" value={u.factorToBase} onChange={(e) => {
                    const next = [...form.units]; next[idx] = { ...u, factorToBase: e.target.value }; setForm({ ...form, units: next })
                  }} />
                  <input className="input text-xs" placeholder="Retail ₹ (opt)" inputMode="decimal" value={u.retail} onChange={(e) => {
                    const next = [...form.units]; next[idx] = { ...u, retail: e.target.value }; setForm({ ...form, units: next })
                  }} />
                  <input className="input text-xs" placeholder="Wholesale ₹ (opt)" inputMode="decimal" value={u.wholesale} onChange={(e) => {
                    const next = [...form.units]; next[idx] = { ...u, wholesale: e.target.value }; setForm({ ...form, units: next })
                  }} />
                  <button className="btn px-2 py-1 text-xs text-red-700" type="button" onClick={() => setForm({ ...form, units: form.units.filter((_, i) => i !== idx) })}>×</button>
                </div>
              ))}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button className="btn" onClick={() => setForm(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={save}>Save Product</button>
            </div>
          </div>
        </div>
      )}

      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="panel w-full max-w-md p-5">
            <h2 className="text-base font-semibold text-navy-900">Adjust Stock · {adjustTarget.name}</h2>
            <p className="mt-1 text-xs text-slate-500">Current stock: {adjustTarget.stockQty} {adjustTarget.baseUnit}. Enter a positive number to add or negative to subtract.</p>
            <div className="mt-4 space-y-3">
              <div><label className="label">Quantity change ({adjustTarget.baseUnit})</label><input className="input" inputMode="decimal" placeholder="e.g. 10 or -2" value={adjustQty} onChange={(e) => setAdjustQty(e.target.value)} /></div>
              <div><label className="label">Reason *</label><input className="input" placeholder="e.g. Physical count correction / damaged" value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} /></div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button className="btn" onClick={() => setAdjustTarget(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={doAdjust}>Save Adjustment</button>
            </div>
          </div>
        </div>
      )}

      {ledgerTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="panel max-h-[85vh] w-full max-w-2xl overflow-y-auto p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-navy-900">Stock Ledger · {ledgerTarget.name}</h2>
              <button className="btn px-2 py-1 text-xs" onClick={() => setLedgerTarget(null)}>Close</button>
            </div>
            <p className="mt-1 text-xs text-slate-500">Current stock: {ledgerTarget.stockQty} {ledgerTarget.baseUnit}</p>
            <table className="mt-3 w-full text-sm">
              <thead><tr><th className="th">Date</th><th className="th">Type</th><th className="th text-right">Change</th><th className="th">Reason</th></tr></thead>
              <tbody>
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="td text-xs text-slate-500">{new Date(m.createdAt).toLocaleString()}</td>
                    <td className="td capitalize">{m.movementType.replace('_', ' ')}</td>
                    <td className={`td text-right font-medium ${m.qtyChangeBase > 0 ? 'text-green-700' : 'text-red-700'}`}>{m.qtyChangeBase > 0 ? '+' : ''}{m.qtyChangeBase}</td>
                    <td className="td text-slate-600">{m.reason || '—'}</td>
                  </tr>
                ))}
                {movements.length === 0 && <tr><td className="td text-slate-500" colSpan={4}>No movements yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}
