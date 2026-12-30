import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { NAV } from '@/lib/nav'
import { Icon } from './Icons'

export default function Layout() {
  const nav = useNavigate()
  return (
    <div className="flex h-full">
      <aside className="flex w-60 shrink-0 flex-col bg-navy-900 text-slate-200">
        <div className="border-b border-white/10 px-4 py-4">
          <div className="text-base font-semibold text-white">Sri Shanmuga Stores</div>
          <div className="text-xs text-slate-400">GPSCo · Billing &amp; Inventory</div>
        </div>
        <div className="px-3 pt-3">
          <button className="btn btn-primary btn-lg w-full !border-white/20 !bg-white !text-navy-800 hover:!bg-navy-50" onClick={() => nav('/billing')}>
            <Icon name="plus" /> New Bill
          </button>
        </div>
        <nav className="mt-3 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
          {NAV.map((n) => (
            <NavLink
              key={n.path}
              to={n.path}
              end={n.path === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded px-3 py-2 text-sm ${isActive ? 'bg-white/15 font-medium text-white' : 'text-slate-300 hover:bg-white/10'}`
              }
            >
              <Icon name={n.icon} className="h-[18px] w-[18px]" />
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/10 px-4 py-2 text-[11px] text-slate-400">Works offline · data stays on this PC</div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  )
}
