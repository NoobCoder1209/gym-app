import type { ReactNode } from 'react'
import { NavLink } from 'react-router'

type Tab = { to: string; label: string; icon: ReactNode }

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" {...stroke}>
      {children}
    </svg>
  )
}

const TodayIcon = (
  <Icon>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Icon>
)

const CalendarIcon = (
  <Icon>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </Icon>
)

const PlanIcon = (
  <Icon>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="M4 6h.01M4 12h.01M4 18h.01" strokeWidth={2.6} />
  </Icon>
)

const SettingsIcon = (
  <Icon>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </Icon>
)

const ScanIcon = (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" {...stroke} strokeWidth={2}>
    <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" />
    <path d="M8 9v6M11 9v6M14 9v6M17 9v6" strokeWidth={1.6} />
  </svg>
)

const left: Tab[] = [
  { to: '/', label: 'Today', icon: TodayIcon },
  { to: '/calendar', label: 'Calendar', icon: CalendarIcon },
]
const right: Tab[] = [
  { to: '/plan', label: 'Plan', icon: PlanIcon },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
]

function TabLink({ tab }: { tab: Tab }) {
  return (
    <NavLink
      to={tab.to}
      end={tab.to === '/'}
      className={({ isActive }) =>
        `flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium tracking-wide transition-colors ${
          isActive ? 'text-text' : 'text-muted'
        }`
      }
    >
      {tab.icon}
      <span>{tab.label}</span>
    </NavLink>
  )
}

/** Fixed bottom navigation. Scan is the raised centre action. */
export function TabBar() {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-[#272b31] bg-tabbar/95 backdrop-blur"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="mx-auto flex h-16 max-w-lg items-center px-2">
        {left.map((t) => (
          <TabLink key={t.to} tab={t} />
        ))}
        <div className="flex flex-1 justify-center">
          <NavLink
            to="/scan"
            aria-label="Scan"
            className={({ isActive }) =>
              `-mt-7 flex size-14 items-center justify-center rounded-[18px] bg-accent text-white transition-transform active:scale-95 ${
                isActive
                  ? 'shadow-[0_0_0_3px_var(--color-bg),0_0_0_5px_var(--color-accent)]'
                  : 'shadow-[0_8px_20px_rgba(59,130,246,.35)]'
              }`
            }
          >
            {ScanIcon}
          </NavLink>
        </div>
        {right.map((t) => (
          <TabLink key={t.to} tab={t} />
        ))}
      </div>
    </nav>
  )
}
