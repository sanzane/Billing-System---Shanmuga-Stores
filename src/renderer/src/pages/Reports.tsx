import { useEffect, useState } from 'react'
import { formatINR } from '@shared/money'
import type { ExportTable, ReportSummary } from '@shared/ipc'
import PageHeader from '@/components/PageHeader'
import { call, errorMessage } from '@/lib/api'
import { monthStartISO, todayISO } from '@/lib/format'

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'warn' }) {
  return (
    <div className="panel px-4 py-3">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`mt-1 text-lg font-semibold ${tone === 'good' ? 'text-green-700' : tone === 'warn' ? 'text-amber-700' : 'text-navy-900'}`}>{value}</div>
    </div>
  )
}

export default function Reports() {
  const [fromDate, setFromDate] = useState(monthStartISO())
  const [toDate, setToDate] = useState(todayISO())
  const [data, setData] = useState<ReportSummary | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = async () => {
    try { setData(await call('reports:summary', fromDate, toDate)) } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }
  useEffect(() => { load() }, [fromDate, toDate])

  const exportCsv = async (table: ExportTable) => {
    try {
      const r = await call('export:csv', table)
      if (r) setMsg({ ok: true, text: `Exported ${r.rows} rows to ${r.path}` })
    } catch (e) { setMsg({ ok: false, text: errorMessage(e) }) }
  }

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle="Sales, GST, stock, outstanding balances and profit"
        actions={
          <div className="flex items-center gap-2">
            <input className="input w-auto" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            <span className="text-slate-400">to</span>
            <input className="input w-auto" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
        }
      />
      <div className="space-y-5 p-6">
        {msg && <div className={`rounded border px-3 py-2 text-sm ${msg.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`}>{msg.text}</div>}

        <div className="flex flex-wrap gap-2">
          {(['invoices', 'products', 'customers', 'suppliers', 'payments', 'expenses', 'stock_movements'] as ExportTable[]).map((t) => (
            <button key={t} className="btn text-xs" onClick={() => exportCsv(t)}>Export {t.replace('_', ' ')} CSV</button>
          ))}
        </div>

        {data && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label={`Sales (${data.salesCount} bills)`} value={formatINR(data.totalSalesPaise)} />
              <Stat label="Collected in period" value={formatINR(data.collectedInPaise)} tone="good" />
              <Stat label="Gross profit" value={formatINR(data.grossProfitPaise)} tone={data.grossProfitPaise >= 0 ? 'good' : 'warn'} />
              <Stat label="Net profit (after expenses)" value={formatINR(data.netProfitPaise)} tone={data.netProfitPaise >= 0 ? 'good' : 'warn'} />
              <Stat label="Purchases" value={formatINR(data.totalPurchasesPaise)} />
              <Stat label="Expenses" value={formatINR(data.totalExpensesPaise)} />
              <Stat label="Stock value (at cost)" value={formatINR(data.stockValuePaise)} />
              <Stat label="Receivables / Payables" value={`${formatINR(data.receivablesPaise)} / ${formatINR(data.payablesPaise)}`} tone={data.receivablesPaise > 0 ? 'warn' : undefined} />
            </div>

            <div className="grid gap-5 xl:grid-cols-2">
              <section className="panel">
                <h2 className="border-b border-slate-200 px-4 py-2.5 text-sm font-semibold text-navy-900">GST Summary</h2>
                <table className="w-full text-sm">
                  <thead><tr><th className="th">Rate</th><th className="th text-right">Taxable</th><th className="th text-right">CGST</th><th className="th text-right">SGST</th><th className="th text-right">IGST</th></tr></thead>
                  <tbody>
                    {data.gstBreakdown.map((g) => (
                      <tr key={g.rateBp}>
                        <td className="td">{g.rateBp / 100}%</td>
                        <td className="td text-right">{formatINR(g.taxablePaise)}</td>
                        <td className="td text-right">{formatINR(g.cgstPaise)}</td>
                        <td className="td text-right">{formatINR(g.sgstPaise)}</td>
                        <td className="td text-right">{formatINR(g.igstPaise)}</td>
                      </tr>
                    ))}
                    <tr className="font-semibold bg-surface">
                      <td className="td">Total</td>
                      <td className="td text-right">{formatINR(data.taxablePaise)}</td>
                      <td className="td text-right">{formatINR(data.cgstPaise)}</td>
                      <td className="td text-right">{formatINR(data.sgstPaise)}</td>
                      <td className="td text-right">{formatINR(data.igstPaise)}</td>
                    </tr>
                  </tbody>
                </table>
              </section>

              <section className="panel">
                <h2 className="border-b border-slate-200 px-4 py-2.5 text-sm font-semibold text-navy-900">Top Products</h2>
                <table className="w-full text-sm">
                  <thead><tr><th className="th">Product</th><th className="th text-right">Qty (base)</th><th className="th text-right">Sales</th><th className="th text-right">Profit</th></tr></thead>
                  <tbody>
                    {data.topProducts.map((p) => (
                      <tr key={p.productName}>
                        <td className="td">{p.productName}</td>
                        <td className="td text-right">{p.qtyBase}</td>
                        <td className="td text-right">{formatINR(p.salesPaise)}</td>
                        <td className="td text-right">{formatINR(p.profitPaise)}</td>
                      </tr>
                    ))}
                    {data.topProducts.length === 0 && <tr><td className="td text-slate-500" colSpan={4}>No sales in this period.</td></tr>}
                  </tbody>
                </table>
              </section>

              <section className="panel">
                <h2 className="border-b border-slate-200 px-4 py-2.5 text-sm font-semibold text-navy-900">Outstanding Customers</h2>
                <table className="w-full text-sm">
                  <thead><tr><th className="th">Customer</th><th className="th">Phone</th><th className="th text-right">Balance</th></tr></thead>
                  <tbody>
                    {data.outstandingCustomers.map((c) => (
                      <tr key={c.id}><td className="td">{c.name}</td><td className="td text-slate-500">{c.phone || '—'}</td><td className="td text-right font-medium text-amber-700">{formatINR(c.balancePaise)}</td></tr>
                    ))}
                    {data.outstandingCustomers.length === 0 && <tr><td className="td text-slate-500" colSpan={3}>No pending receivables.</td></tr>}
                  </tbody>
                </table>
              </section>

              <section className="panel">
                <h2 className="border-b border-slate-200 px-4 py-2.5 text-sm font-semibold text-navy-900">Low-stock Report</h2>
                <table className="w-full text-sm">
                  <thead><tr><th className="th">Product</th><th className="th text-right">In stock</th><th className="th text-right">Min</th><th className="th text-right">Value</th></tr></thead>
                  <tbody>
                    {data.lowStock.map((p) => (
                      <tr key={p.id}><td className="td">{p.name}</td><td className="td text-right text-amber-700 font-medium">{p.stockQty} {p.unit}</td><td className="td text-right">{p.minStock}</td><td className="td text-right">{formatINR(p.valuePaise)}</td></tr>
                    ))}
                    {data.lowStock.length === 0 && <tr><td className="td text-slate-500" colSpan={4}>All stocked above minimum.</td></tr>}
                  </tbody>
                </table>
              </section>
            </div>
          </>
        )}
      </div>
    </>
  )
}
