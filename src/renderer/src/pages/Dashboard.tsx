import { useNavigate } from 'react-router-dom'
import { formatINR } from '@shared/money'
import PageHeader from '@/components/PageHeader'
import { Icon } from '@/components/Icons'
import { useCall } from '@/lib/api'

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'warn' }) {
  return (
    <div className="panel px-4 py-3">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${tone === 'warn' ? 'text-amber-700' : 'text-navy-900'}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-400">{hint}</div>}
    </div>
  )
}

export default function Dashboard() {
  const nav = useNavigate()
  const { data, error, loading } = useCall('dashboard:summary')

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={data ? `Today · ${data.date}` : 'Today'}
        actions={<button className="btn btn-primary btn-lg" onClick={() => nav('/billing')}><Icon name="plus" /> New Bill</button>}
      />
      <div className="space-y-5 p-6">
        {error && <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">Could not load figures: {error}</div>}
        {loading && !data && <div className="text-sm text-slate-500">Loading…</div>}
        {data && (
          <>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
              <Stat label="Today's sales" value={formatINR(data.salesPaise)} />
              <Stat label="Invoices today" value={String(data.invoiceCount)} />
              <Stat label="Amount collected" value={formatINR(data.collectedPaise)} hint="Payments received today" />
              <Stat label="Outstanding payments" value={formatINR(data.outstandingPaise)} hint="Unpaid on all invoices" tone={data.outstandingPaise > 0 ? 'warn' : undefined} />
              <Stat label="Expenses today" value={formatINR(data.expensesPaise)} />
              <Stat label="Estimated gross profit" value={formatINR(data.grossProfitPaise)} hint="Sales value minus purchase cost" />
            </div>
            <div className="grid gap-5 xl:grid-cols-2">
              <section className="panel">
                <h2 className="border-b border-slate-200 px-4 py-2.5 text-sm font-semibold text-navy-900">Low-stock products</h2>
                {data.lowStock.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-slate-500">No products are below their minimum stock.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead><tr><th className="th">Product</th><th className="th text-right">In stock</th><th className="th text-right">Minimum</th></tr></thead>
                    <tbody>
                      {data.lowStock.map((p) => (
                        <tr key={p.id}><td className="td">{p.name}</td>
                          <td className="td text-right font-medium text-amber-700">{p.stockQty} {p.unit}</td>
                          <td className="td text-right text-slate-500">{p.minStock}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
              <section className="panel">
                <h2 className="border-b border-slate-200 px-4 py-2.5 text-sm font-semibold text-navy-900">Recent transactions</h2>
                {data.recent.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-slate-500">Nothing recorded yet. Transactions will appear here once billing is in use.</p>
                ) : (
                  <table className="w-full text-sm">
                    <tbody>
                      {data.recent.map((r) => (
                        <tr key={`${r.kind}-${r.id}`}>
                          <td className="td w-24 text-xs uppercase text-slate-400">{r.kind}</td>
                          <td className="td">{r.label}</td>
                          <td className="td text-right font-medium">{formatINR(r.amountPaise)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </>
  )
}
