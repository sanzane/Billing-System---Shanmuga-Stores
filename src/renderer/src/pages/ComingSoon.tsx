import PageHeader from '@/components/PageHeader'
import { NAV } from '@/lib/nav'

/** Honest placeholder: the module's screens are not built yet. Lists what the schema already supports. */
export default function ComingSoon({ path, planned }: { path: string; planned: string[] }) {
  const item = NAV.find((n) => n.path === path)!
  return (
    <>
      <PageHeader title={item.label} subtitle={item.blurb} />
      <div className="p-6">
        <div className="panel max-w-2xl p-5">
          <div className="inline-block rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">Not built yet</div>
          <p className="mt-3 text-sm text-slate-600">
            This screen is a placeholder. The database tables and services it will use are already in place, but there is nothing to
            operate here yet.
          </p>
          <div className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">Planned for this module</div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {planned.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </div>
      </div>
    </>
  )
}
