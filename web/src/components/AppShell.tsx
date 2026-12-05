import { NavLink, Outlet } from 'react-router-dom'
import { useApp } from '../context/AppState'
import { Logo } from './ui'

const links = [
  ['/app', 'Overview'],
  ['/app/analytics', 'Attention'],
  ['/app/content', 'Content'],
  ['/app/preferences', 'Preferences'],
  ['/app/interventions', 'Interventions'],
  ['/app/reports', 'Reports'],
  ['/app/settings', 'Settings'],
]

export function AppShell() {
  const { user, bundle, signOut } = useApp()
  return (
    <div className="min-h-screen bg-paper">
      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-5 lg:grid-cols-[220px_1fr] lg:px-6">
        <aside className="lg:sticky lg:top-5 lg:self-start">
          <Logo to="/app" />
          <nav className="mt-5 flex gap-2 overflow-x-auto lg:flex-col">
            {links.map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/app'}
                className={({ isActive }) =>
                  `rounded-full px-3 py-2 text-sm whitespace-nowrap ${isActive ? 'bg-navy text-paper-2' : 'text-navy hover:bg-sand'}`
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="mt-5 hidden text-sm text-muted lg:block">
            <p>{user?.name || user?.email}</p>
            <p className="mt-1 capitalize">{bundle?.dataMode === 'empty' ? 'No records yet' : `${bundle?.dataMode} records`}</p>
            <button className="mt-3 text-accent" type="button" onClick={() => void signOut()}>Sign out</button>
          </div>
        </aside>
        <div>
          <div className="mb-4 flex items-center justify-between lg:hidden">
            <p className="text-sm text-muted">{user?.email}</p>
            <button className="text-sm text-accent" type="button" onClick={() => void signOut()}>Sign out</button>
          </div>
          <Outlet />
        </div>
      </div>
    </div>
  )
}
