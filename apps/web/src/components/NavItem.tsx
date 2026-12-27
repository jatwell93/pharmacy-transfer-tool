import React from 'react';
import { NavLink } from 'react-router';

interface NavItemProps {
  icon: React.ReactNode;
  label: string;
  disabled: boolean;
  href?: string;
}

const BASE = 'flex items-center gap-3 min-h-[44px] mx-2 px-3 rounded-md text-sm font-medium';

export default function NavItem({ icon, label, disabled, href = '#' }: NavItemProps) {
  const content = (
    <>
      <span aria-hidden="true" className="w-4 h-4 flex-shrink-0">{icon}</span>
      <span>{label}</span>
    </>
  );

  if (disabled) {
    return (
      <a
        aria-disabled="true"
        title="Coming soon"
        className={`${BASE} text-[var(--ink-meta)] cursor-not-allowed`}
      >
        {content}
      </a>
    );
  }

  return (
    <NavLink
      to={href}
      end={href === '/'}
      className={({ isActive }) =>
        `${BASE} transition-colors ${
          isActive
            ? 'bg-[var(--color-teal-50)] text-[var(--color-teal-text)]'
            : 'text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink)]'
        }`
      }
    >
      {content}
    </NavLink>
  );
}
