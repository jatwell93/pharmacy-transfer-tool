import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { UserButton, SignOutButton } from '@clerk/react';
import { LayoutDashboard, Upload, GitCompare, CreditCard, Settings, LogOut, Sun, Moon, Menu, X } from 'lucide-react';
import NavItem from './NavItem';
import { useApiVersion } from '../hooks/useApiVersion';
import logoFull from '../../../../brand-identity/logo/pharmiq-logo-full.svg';
import logoReversed from '../../../../brand-identity/logo/pharmiq-logo-reversed.svg';

interface AppShellProps {
  children: ReactNode;
}

const ICON_BUTTON =
  'inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink)] transition-colors';

export default function AppShell({ children }: AppShellProps) {
  const [isDark, setIsDark] = useState(
    () => typeof window !== 'undefined' && localStorage.getItem('theme') === 'dark'
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const apiVersion = useApiVersion();

  // Close the narrow-screen drawer after navigating.
  useEffect(() => setMenuOpen(false), [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    sidebarRef.current?.querySelector('a')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    const wide = window.matchMedia('(min-width: 64rem)');
    const onWide = () => wide.matches && setMenuOpen(false);
    document.addEventListener('keydown', onKey);
    wide.addEventListener('change', onWide);
    return () => {
      document.removeEventListener('keydown', onKey);
      wide.removeEventListener('change', onWide);
    };
  }, [menuOpen]);

  function handleThemeToggle() {
    const next = !isDark;
    setIsDark(next);
    if (next) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }

  return (
    <div className="flex flex-col min-h-screen">
      {/* Header */}
      <header className="h-[var(--topbar-height)] bg-[var(--surface-1)] border-b border-[var(--hairline-strong)] flex items-center justify-between gap-2 px-3 lg:px-6 flex-shrink-0">
        <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:bg-[var(--surface-1)] focus:text-[var(--color-teal-text)] focus:px-3 focus:py-1 focus:rounded-md focus:z-50">
          Skip to main content
        </a>
        <div className="flex items-center gap-1 min-w-0">
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setMenuOpen(open => !open)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="app-sidebar"
            className={`${ICON_BUTTON} lg:hidden`}
          >
            {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
          <Link to="/" className="flex items-center gap-3 min-w-0" aria-label="Go to Dashboard">
            <img src={isDark ? logoReversed : logoFull} alt="PharmIQ" className="h-10 w-auto flex-shrink-0" />
            <span className="hidden sm:block truncate border-l border-[var(--hairline-strong)] pl-3 text-sm font-semibold text-[var(--ink-muted)]">
              Deadstock Optimiser
            </span>
          </Link>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={handleThemeToggle}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className={ICON_BUTTON}
          >
            {isDark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
          </button>
          <UserButton />
        </div>
      </header>

      {/* Body: sidebar + main */}
      <div className="flex flex-1 min-w-0">
        {menuOpen && (
          <div
            className="fixed inset-0 top-[var(--topbar-height)] z-30 bg-black/40 lg:hidden"
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Sidebar: static on desktop, drawer below lg */}
        <aside
          id="app-sidebar"
          ref={sidebarRef}
          className={`w-60 flex-shrink-0 flex flex-col bg-[var(--surface-2)] border-r border-[var(--hairline-strong)] max-lg:fixed max-lg:bottom-0 max-lg:left-0 max-lg:top-[var(--topbar-height)] max-lg:z-40 max-lg:overflow-y-auto ${
            menuOpen ? '' : 'max-lg:hidden'
          }`}
        >
          <nav aria-label="Main navigation" className="flex-1 py-3 flex flex-col gap-1">
            <NavItem
              icon={<LayoutDashboard size={16} aria-hidden="true" />}
              label="Dashboard"
              disabled={false}
              href="/"
            />
            <NavItem
              icon={<Upload size={16} aria-hidden="true" />}
              label="Upload"
              disabled={false}
              href="/upload"
            />
            <NavItem
              icon={<GitCompare size={16} aria-hidden="true" />}
              label="Match"
              disabled={false}
              href="/match"
            />
            <NavItem
              icon={<CreditCard size={16} aria-hidden="true" />}
              label="Billing"
              disabled={false}
              href="/billing"
            />
          </nav>

          {/* Sidebar footer */}
          <div className="border-t border-[var(--hairline-strong)] py-3 flex flex-col gap-1">
            <NavItem
              icon={<Settings size={16} aria-hidden="true" />}
              label="Settings"
              disabled={true}
            />
            <SignOutButton>
              <button
                type="button"
                className="flex items-center gap-3 min-h-[44px] mx-2 px-3 rounded-md text-sm font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink)] transition-colors"
              >
                <LogOut size={16} aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </SignOutButton>
            {apiVersion && <p className="px-5 pt-1 text-xs text-[var(--ink-muted)]">API v{apiVersion}</p>}
          </div>
        </aside>

        {/* Main content */}
        <main id="main-content" inert={menuOpen} className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 bg-[var(--surface-1)]">
          <div className="max-w-[var(--content-max-width)]">{children}</div>
        </main>
      </div>
    </div>
  );
}
