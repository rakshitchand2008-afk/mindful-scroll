import { useState } from 'react'
import { BarChart3, Home, Menu, Settings2, Tv, X } from 'lucide-react'
import { NavLink, Outlet } from 'react-router-dom'
import { useApp } from '../context/AppState'
import { Logo } from './ui'

const links = [
  { to: '/app', label: 'Overview', icon: Home, end: true },
  { to: '/app/insights', label: 'Insights', icon: BarChart3, end: false },
  { to: '/app/content', label: 'Content', icon: Tv, end: false },
  { to: '/app/settings', label: 'Settings', icon: Settings2, end: false },
]

export function AppShell() {
  const { user, bundle, cloudActivity, signOut } = useApp()
  const [menuOpen, setMenuOpen] = useState(false)
  const hasCloudActivity = Boolean(cloudActivity?.sessions.length || cloudActivity?.activities.length)
  return (
    <div className="journal-shell min-h-screen text-ink">
      <div className="mx-auto grid min-h-screen max-w-[1440px] gap-5 px-4 py-4 sm:px-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10 lg:px-9 lg:py-8">
        <aside className="journal-sidebar self-start lg:sticky lg:top-8 lg:flex lg:max-h-[calc(100vh-4rem)] lg:flex-col">
          <div className="flex items-center justify-between">
            <Logo to="/app" />
            <button
              aria-expanded={menuOpen}
              aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
              aria-controls="primary-navigation"
              className="journal-menu-toggle grid h-10 w-10 place-items-center rounded-xl border border-line bg-paper-2 text-ink hover:bg-sand lg:hidden"
              onClick={() => setMenuOpen(!menuOpen)}
              type="button"
            >
              {menuOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
          </div>
          <span className="journal-sidebar-note mt-2 hidden text-[10px] font-medium tracking-[0.16em] text-muted lg:block">Mindful browsing · field notes</span>
          <nav id="primary-navigation" className={`journal-navigation ${menuOpen ? 'mt-4 flex' : 'hidden'} flex-col gap-1 rounded-2xl border border-line bg-paper-2 p-2 lg:mt-8 lg:flex lg:border-0 lg:bg-transparent lg:p-0`}>
            {links.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  `journal-paper-tab journal-nav-link flex items-center gap-3 rounded-xl px-3.5 py-3 text-sm transition-colors ${isActive ? 'journal-nav-active' : 'text-muted hover:bg-[#faf8fd] hover:text-ink'}`
                }
              >
                <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="journal-account mt-5 hidden border-t border-line pt-4 text-sm text-muted lg:block">
            <p className="truncate text-ink">{user?.name || user?.email}</p>
            <p className="mt-1">{user?.isDemo ? 'Sample workspace' : bundle?.dataMode === 'empty' ? 'No activity yet' : hasCloudActivity ? 'Imported + synced activity' : `${bundle?.dataMode} data`}</p>
            <button className="journal-signout mt-3 text-accent hover:text-ink" type="button" onClick={() => void signOut()}>Sign out</button>
          </div>
        </aside>
        <main className="min-w-0 pb-8">
          <div className="journal-topbar mb-7 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
            <p className="text-xs text-muted sm:text-sm">{user?.isDemo ? 'Sample workspace' : user?.name || user?.email}</p>
            <div className="flex items-center gap-3">
              <span className="journal-source-badge inline-flex items-center gap-2 rounded-full border border-line bg-paper-2 px-3 py-1.5 text-xs text-muted">
                <span className={`h-1.5 w-1.5 rounded-full ${bundle?.dataMode === 'empty' ? 'bg-[#b8b2c1]' : bundle?.dataMode === 'demo' ? 'bg-[#a78bce]' : 'bg-[#78977f]'}`} />
                {bundle?.dataMode === 'empty' ? 'No activity' : bundle?.dataMode === 'demo' ? 'Fictional sample' : hasCloudActivity ? 'Synced + imported' : 'Imported'}
              </span>
              <button className="text-sm text-accent hover:text-ink lg:hidden" type="button" onClick={() => void signOut()}>Sign out</button>
            </div>
          </div>
          <Outlet />
        </main>
      </div>
    </div>
  )
}
