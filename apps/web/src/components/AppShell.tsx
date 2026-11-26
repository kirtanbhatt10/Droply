import { Download, History, Info, Settings } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { cn } from '../utils/cn';
import { Logo } from './Logo';

const NAV = [
  { to: '/join', label: 'Receive', icon: Download },
  { to: '/history', label: 'History', icon: History },
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/about', label: 'How it works', icon: Info },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-surface focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4 sm:px-8">
        <Link to="/" aria-label="Droply home" className="rounded-xl">
          <Logo />
        </Link>
        <nav aria-label="Main">
          <ul className="flex items-center sm:gap-1">
            {NAV.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-2 rounded-full px-2 py-2 text-sm font-medium transition-colors sm:px-3',
                      isActive
                        ? 'bg-surface text-ink shadow-sm ring-1 ring-line'
                        : 'text-muted hover:text-ink',
                    )
                  }
                >
                  <Icon aria-hidden="true" className="size-4.5" />
                  <span className={to === '/join' ? '' : 'sr-only md:not-sr-only'}>{label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 sm:px-8">
        {children}
      </main>
      <footer className="mx-auto w-full max-w-6xl px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-sm text-muted sm:px-8">
        Files go straight between your devices. The Droply server only introduces them.
      </footer>
    </div>
  );
}
